import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { split, rank, normalize, extract } from "../rag.js";

test("chunk overlap preserves boundaries and page numbers", () => {
  const rows = split(["", "abc ".repeat(500)]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].page, 2);
  assert.equal(rows[0].text.slice(-160), rows[1].text.slice(0, 160));
  assert.throws(() => split(["  "]), /empty/);
  assert.throws(() => split(Array(701).fill("x")), /large/);
});
test("cosine threshold excludes orthogonal passages", () => {
  const a = normalize([3, 4, ...Array(766).fill(0)]);
  const b = normalize([4, -3, ...Array(766).fill(0)]);
  const rows = [
    { text: "a", vector: a, page: 1 },
    { text: "b", vector: b, page: 2 },
  ];
  assert.deepEqual(rank(rows, "x", a), [{ text: "a", page: 1, score: 1 }]);
  assert.throws(() => normalize([1]));
});
test("real PDF extraction retrieves the workshop and rejects irrelevant questions", async () => {
  const rows = split(await extract(await readFile("public/sample.pdf")));
  assert.equal(rank(rows, "When is the planting workshop?")[0].page, 2);
  assert.deepEqual(rank(rows, "Who won the tennis championship?"), []);
  await assert.rejects(extract(Buffer.from("%PDF-invalid")));
});
