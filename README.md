# AskPDF

Ask questions about a PDF and inspect the passages behind each answer. Includes a two-page sample, mobile layout, upload progress, follow-up questions and expandable page references.

## Run locally with Docker Desktop

From the project directory, run:

```sh
docker compose up --build
```

Open [localhost:3000](http://localhost:3000), select **Try a sample document**, and send the suggested question. The workshop starts at 10 am on page 2. Expand the page reference to check the text.

**Enable generative RAG** by copying `.env.example` to `.env`, setting `GEMINI_API_KEY` to your own key and running the compose command again. The header should say **Gemini · AI answers**. Upload the document again after switching modes. Keep the key out of Git. Gemini receives extracted text and questions and may charge for usage.

Without a key, **Local · Extracts** uses keyword overlap and quotes the best passage. This mode runs offline after installation and makes no model calls. It works best with terms from the PDF.

## Run without Docker

Use Node.js 24 and Poppler's `pdftotext` on PATH. On Ubuntu or WSL install `poppler-utils`. On Windows, Docker Desktop avoids the Poppler setup.

```sh
npm ci
npm test
npm start
```

Without REDIS_URL this runs one process with temporary in-memory storage, limited to 30 documents. For separate processes set both REDIS_URL and MONGO_URL (including database name) in .env, then run npm start and npm run worker in separate terminals with the same configuration.

## How retrieval works

1. POST /api/docs accepts one multipart field named pdf (20 MiB maximum), queues the file, and returns HTTP 202 with a random document ID. Mutating routes require the X-AskPDF header set to 1.
2. The worker consumes IDs with Redis BRPOP. It reads the temporary file, extracts text with Poppler, then splits each page into chunks of up to 1,200 characters with 160 characters of overlap. GET /api/docs/:id reads progress from a Redis hash.
3. In Gemini mode each chunk gets a normalized 768-dimensional gemini-embedding-2 vector. The worker saves the entire index in one MongoDB document so partial indexes are never published. Temporary uploads are removed on completion or failure.
4. POST /api/docs/:id/ask accepts JSON with question and optional previous question. For references such as “it” the previous question helps retrieval. Node ranks passages by cosine similarity and keeps up to four with scores of at least MIN_SCORE (default 0.7). This is a tunable heuristic. No matches means no generation call.
5. The API streams newline-delimited JSON containing sources, text fragments and a final done event. The UI renders plain text. Expand a passage to verify citations. DELETE /api/docs/:id clears the job and index.

## Tests

`npm test` covers PDF extraction, retrieval, refusal, chunk limits, mocked Gemini streaming, and an HTTP upload-to-deletion test. To exercise real services use an isolated test database and Redis instance with no other workers:

```sh
TEST_STACK=1 REDIS_URL=redis://localhost:6379 MONGO_URL=mongodb://localhost:27017/askpdf_test npm test
```

## Scope and trade-offs

- Intended for local use. IDs act as bearer secrets. Add user authentication, ownership checks, HTTPS, stronger resource isolation and quotas before public hosting.
- Selectable text only. No OCR. Extraction is capped at 4 MiB and 700 passages. The app scans one document per question, so a vector database is unnecessary at this scale.
- Indexes expire after about 24 hours. Queued PDF bytes expire after 30 minutes. Redis is ephemeral in Compose. A worker crash after BRPOP can lose a job. Re-upload if processing times out. Add a durable queue with leases and retries before scaling.
- Retrieved text can contain misleading instructions. The prompt requests grounded answers and page citations, but the model can still make mistakes. Check the original evidence.

## Public demo on Vercel

The Vercel build serves a stateless demo using PDF.js for extraction. It accepts PDFs up to approximately 2 MB and 150 pages. Questions are matched in the browser using keyword overlap. The demo does not use Redis, MongoDB or Gemini. For the full RAG stack, use Docker Compose and configure a Gemini key as described above. PDF bytes are sent to the extraction endpoint and are not intentionally stored by the app.
