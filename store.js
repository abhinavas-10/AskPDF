import Redis from "ioredis";
import { MongoClient } from "mongodb";
import { extract, split, index, model } from "./rag.js";

const ttl = 86400;
const queue = "askpdf:jobs";
const memory = new Map();
const job = (id) => "askpdf:job:" + id;
const file = (id) => "askpdf:file:" + id;
export const redis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 })
  : null;
let docs;
if (redis) {
  const client = await new MongoClient(process.env.MONGO_URL).connect();
  docs = client.db().collection("documents");
  await docs.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}
export async function status(id) {
  const value = redis ? await redis.hgetall(job(id)) : memory.get(id)?.info;
  return value?.state ? value : null;
}
export async function read(id) {
  return redis
    ? docs.findOne({ _id: id, expiresAt: { $gt: new Date() } })
    : memory.get(id)?.doc;
}
export async function remove(id) {
  memory.delete(id);
  if (redis) {
    await redis.del(job(id), file(id));
    await docs.deleteOne({ _id: id });
  }
}
export async function submit(id, buffer) {
  const info = { state: "Queued", model };
  if (redis) {
    const result = await redis
      .multi()
      .set(file(id), buffer, "EX", 1800)
      .hset(job(id), info)
      .expire(job(id), ttl)
      .lpush(queue, id)
      .exec();
    if (result.some(([err]) => err)) {
      await remove(id);
      throw Error("Queue failed");
    }
  } else {
    if (memory.size >= 30) throw Error("Capacity");
    memory.set(id, { info });
    setTimeout(() => memory.delete(id), ttl * 1000).unref();
    setImmediate(() => processJob(id, buffer));
  }
}
async function update(id, state) {
  if (redis) {
    const ok = await redis.eval(
      "if redis.call('exists',KEYS[1])==0 then return 0 end redis.call('hset',KEYS[1],'state',ARGV[1]) return 1",
      1,
      job(id),
      state,
    );
    if (!ok) throw Error("Removed");
  } else memory.get(id).info.state = state;
}
async function processJob(id, buffer) {
  try {
    if (!buffer) throw Error("expired");
    await update(id, "Extracting text");
    const pages = await extract(buffer);
    await update(id, "Splitting pages");
    const rows = split(pages);
    await index(rows, (state) => update(id, state));
    await update(id, "Saving index");
    const doc = {
      _id: id,
      model,
      rows,
      expiresAt: new Date(Date.now() + ttl * 1000),
    };
    if (redis) await docs.insertOne(doc);
    else memory.get(id).doc = doc;
    await update(id, "Ready");
  } catch (error) {
    console.error("Indexing failed:", error.code || error.message.slice(0, 35));
    if (redis) await docs.deleteOne({ _id: id });
    const reason = new Map([
      ["empty", "No searchable text. Try a PDF with selectable text."],
      ["large", "Too much text. Split the PDF into smaller files."],
      ["expired", "Upload expired. Upload again."],
    ]);
    await update(
      id,
      "Failed: " +
        (reason.get(error.message) ||
          "Check the PDF and server configuration."),
    ).catch(() => {});
  } finally {
    if (redis) await redis.del(file(id));
  }
}
export async function work() {
  if (!redis) throw Error("Set REDIS_URL and MONGO_URL for separate workers");
  const blocking = redis.duplicate();
  while (true) {
    const [, id] = await blocking.brpop(queue, 0);
    if ((await status(id))?.model !== model) {
      await remove(id);
      continue;
    }
    await processJob(id, await redis.getBuffer(file(id)));
  }
}
