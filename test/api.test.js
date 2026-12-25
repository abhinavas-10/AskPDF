import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";

test(
  "upload, poll, ask and delete through HTTP",
  { timeout: 20000 },
  async (t) => {
    const env = {
      ...process.env,
      PORT: "39128",
      HOST: "127.0.0.1",
      GEMINI_API_KEY: "",
    };
    if (!process.env.TEST_STACK) env.REDIS_URL = "";
    function launch(file) {
      const p = spawn(process.execPath, [file], {
        env,
        stdio: ["ignore", "pipe", "inherit"],
      });
      t.after(() => p.kill());
      return p;
    }
    if (env.REDIS_URL) launch("worker.js");
    await once(launch("server.js").stdout, "data", {
      signal: AbortSignal.timeout(10000),
    });
    const api = "http://127.0.0.1:" + env.PORT + "/api/docs";
    const headers = { "X-AskPDF": "1" };
    function upload(data) {
      const body = new FormData();
      body.append("pdf", new Blob([data]), "example.pdf");
      return fetch(api, { method: "POST", headers, body });
    }
    assert.equal((await upload("not a PDF")).status, 400);
    const r = await upload(await readFile("public/sample.pdf"));
    assert.equal(r.status, 202);
    const path = api + "/" + (await r.json()).id;
    let state;
    for (let i = 0; i < 60; i++) {
      state = (await (await fetch(path)).json()).state;
      if (state === "Ready" || state.startsWith("Failed")) break;
      await pause(100);
    }
    assert.equal(state, "Ready");
    const ask = () =>
      fetch(path + "/ask", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ question: "When is the planting workshop?" }),
      });
    const events = (await (await ask()).text())
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(events[0].sources[0].page, 2);
    assert.match(events[1].text, /10 am/);
    assert.ok(events[2].done);
    assert.equal(
      (await fetch(path, { method: "DELETE", headers })).status,
      204,
    );
    assert.equal((await fetch(path)).status, 404);
    assert.equal((await ask()).status, 409);
  },
);
