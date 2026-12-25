import express from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { answer, model } from "./rag.js";
import { submit, status, read, remove } from "./store.js";

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.set("Referrer-Policy", "no-referrer");
  next();
});
app.use(express.static("public"));
app.use("/api", express.json({ limit: "12kb" }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET" && req.get("X-AskPDF") !== "1")
    return res.sendStatus(403);
  next();
});
app.get("/api/mode", (req, res) => res.json({ model }));
const upload = multer({
  limits: { files: 1, fileSize: 20 * 1024 * 1024, fields: 0 },
});
app.post(
  "/api/docs",
  rateLimit({ windowMs: 60000, limit: 8 }),
  upload.single("pdf"),
  async (req, res) => {
    const data = req.file?.buffer;
    if (data?.toString("ascii", 0, 5) !== "%PDF-")
      return res.status(400).json({ error: "Choose a valid PDF." });
    const id = randomUUID();
    await submit(id, data);
    res.status(202).json({ id });
  },
);
app.param("id", (req, res, next, id) =>
  /^[a-f0-9-]{36}$/.test(id) ? next() : res.sendStatus(404),
);
app.get("/api/docs/:id", async (req, res) => {
  const job = await status(req.params.id);
  if (!job) return res.sendStatus(404);
  res.json(job);
});
app.delete("/api/docs/:id", async (req, res) => {
  await remove(req.params.id);
  res.sendStatus(204);
});
app.post(
  "/api/docs/:id/ask",
  rateLimit({ windowMs: 60000, limit: 25 }),
  async (req, res) => {
    const { question, previous = "" } = req.body || {};
    if (
      typeof question !== "string" ||
      !question.trim() ||
      question.length > 1000 ||
      typeof previous !== "string" ||
      previous.length > 1000
    )
      return res.sendStatus(400);
    const doc = await read(req.params.id);
    if (!doc || doc.model !== model) return res.sendStatus(409);
    res.type("application/x-ndjson");
    const send = (event) => res.write(JSON.stringify(event) + "\n");
    try {
      await answer(doc.rows, question, previous, send);
      send({ done: true });
    } catch {
      send({
        error:
          "Answer interrupted. Check Gemini configuration or quota and retry.",
      });
    }
    res.end();
  },
);
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError)
    return res.status(400).json({ error: "Upload one PDF up to 20 MB." });
  res
    .status(err.status || 503)
    .json({ error: "Request failed. Check the services and retry." });
});
app.listen(process.env.PORT || 3000, process.env.HOST || "127.0.0.1", () =>
  console.log("AskPDF listening"),
);
