const $ = (id) => document.getElementById(id);
let url,
  previous = "",
  local;
function busy(value) {
  for (const el of document.querySelectorAll("button,input"))
    el.disabled = value;
}
async function api(path, options = {}) {
  const r = await fetch(path, {
    ...options,
    headers: { "X-AskPDF": "1", ...options.headers },
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => null))?.error ||
        (r.status === 429
          ? "Too many requests. Try again in a minute."
          : "Request failed. Check the server or upload again."),
    );
  return r;
}
async function init() {
  try {
    local = (await (await api("/api/mode")).json()).model === "local";
    $("mode").textContent = local ? "Local · Extracts" : "Gemini · AI answers";
    $("privacy").textContent = local
      ? "Local mode finds matching passages without sending text to Gemini."
      : "PDF text and questions go to Gemini. Check citations before relying on answers.";
    busy(false);
  } catch (e) {
    $("status").textContent = e.message;
  }
}
init();
function add(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  $("thread").append(el);
  return el;
}
let uploading = false;
async function start(file) {
  if (uploading || url || !file) return;
  uploading = true;
  busy(true);
  $("status").textContent = "Uploading…";
  try {
    const data = new FormData();
    data.append("pdf", file);
    const { id } = await (
      await api("/api/docs", { method: "POST", body: data })
    ).json();
    url = "/api/docs/" + id;
    const until = Date.now() + 15 * 60 * 1000;
    while (true) {
      const { state } = await (await api(url)).json();
      if (state === "Ready") break;
      if (state.startsWith("Failed")) throw Error(state);
      if (Date.now() > until)
        throw Error("Processing timed out. Check the worker and try again.");
      $("status").textContent = state + "…";
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    $("status").textContent = "";
    $("home").hidden = true;
    $("chat").hidden = false;
    $("name").textContent = file.name;
    add(
      "article",
      local
        ? "Ready. Ask a question using words from the PDF to find matching passages."
        : "Ready. Ask a question to get an answer with page references.",
    );
    if (file.name === "Field guide.pdf")
      $("question").value = "When is the planting workshop?";
  } catch (e) {
    $("status").textContent = e.message;
    if (url) await api(url, { method: "DELETE" }).catch(() => {});
    url = null;
  } finally {
    uploading = false;
    busy(false);
    $("question").focus();
  }
}
$("pick").onclick = () => $("file").click();
$("file").onchange = (e) => {
  start(e.target.files[0]);
  e.target.value = "";
};
$("sample").onclick = async () => {
  try {
    await start(
      new File([await (await api("/sample.pdf")).blob()], "Field guide.pdf", {
        type: "application/pdf",
      }),
    );
  } catch (e) {
    $("status").textContent = e.message;
  }
};
const drop = $("drop");
drop.ondragover = (e) => {
  e.preventDefault();
  drop.className = "active";
};
drop.ondragleave = () => (drop.className = "");
drop.ondrop = (e) => {
  e.preventDefault();
  drop.className = "";
  start(e.dataTransfer.files[0]);
};
$("reset").onclick = async () => {
  try {
    await api(url, { method: "DELETE" });
    location.reload();
  } catch (e) {
    $("status").textContent = e.message;
  }
};
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  const question = $("question").value.trim();
  if (!question) return;
  busy(true);
  $("question").value = "";
  add("article", question, "user");
  const out = add("article", "Searching…");
  out.scrollIntoView();
  let sources = [],
    text = "",
    done = false;
  try {
    const r = await api(url + "/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, previous }),
    });
    let buffer = "";
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const lines = (buffer + chunk.value).split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw Error(event.error);
        if (event.sources) sources = event.sources;
        if (event.text) out.textContent = text += event.text;
        if (event.done) done = true;
      }
    }
    if (!done) throw Error("Connection interrupted. Retry your question.");
    if (sources.length) previous = question;
    for (const source of sources) {
      const box = add("details", "");
      const title = document.createElement("summary");
      title.textContent = "Page " + source.page + " · View passage";
      const quote = document.createElement("blockquote");
      quote.textContent = source.text;
      box.append(title, quote);
    }
  } catch (e) {
    out.textContent = e.message;
  } finally {
    busy(false);
    $("question").focus();
  }
};
