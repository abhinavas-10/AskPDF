import test from "node:test";
import assert from "node:assert/strict";
process.env.GEMINI_API_KEY = "unit-test";
process.env.MIN_SCORE = "0.7";
const { index, answer } = await import("../rag.js");
test("Gemini adapter indexes, filters evidence and streams separate deltas", async (t) => {
  const rows = [
    { text: "Planting workshop", page: 2 },
    { text: "Unrelated", page: 1 },
  ];
  const events = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (url.endsWith(":embedContent")) {
      assert.equal(body.outputDimensionality, 768);
      const values = Array(768).fill(0);
      values[body.content.parts[0].text.includes("Unrelated") ? 1 : 0] = 1;
      return Response.json({ embedding: { values } });
    }
    assert.match(url, /streamGenerateContent/);
    assert.ok(!opts.body.includes("Unrelated"));
    return new Response(
      ["Workshop", " [p. 2]"]
        .map(
          (text) =>
            "data: " +
            JSON.stringify({
              candidates: [{ content: { parts: [{ text }] } }],
            }) +
            "\n\n",
        )
        .join(""),
    );
  });
  await index(rows, () => {});
  await answer(rows, "When is the workshop?", "", (event) =>
    events.push(event),
  );
  assert.equal(events[0].sources.length, 1);
  assert.equal(events[0].sources[0].page, 2);
  assert.deepEqual(events.slice(1), [
    { text: "Workshop" },
    { text: " [p. 2]" },
  ]);
});
