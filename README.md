# kb-sync-tnh

Syncs support.optisigns.com articles (Zendesk API) to an OpenAI vector store, uploading only new or updated ones.

**Why JavaScript instead of Python:** the job description mentions JavaScript and TypeScript training, and I know them better than Python. I see this test as being about logic and problem solving, which I can show best in a language I understand well. The entry point is `main.js` (instead of `main.py`).

## Setup and run locally

```bash
npm install
cp .env.sample .env    # fill in API_KEY and VECTOR_STORE_ID
npm start
```

## Run with Docker

The job runs once and exits with code 0.

```bash
docker build -t kb-sync-tnh .
docker run --rm -e API_KEY=your-openai-key -e VECTOR_STORE_ID=your-store-id kb-sync-tnh
```

If `VECTOR_STORE_ID` is not set, a new vector store is created.

## How it works

- **Scrape:** saved as `articles/<slug>.md` with headings, code blocks, tables and links; `Article URL:` under the title and headings.
- **Delta:** uploaded as `<articleId>-<sha256>.md`. New ID = _added_, new hash = _updated_ (old file deleted), else _skipped_. No database needed.
- **Chunking:** static, 4096 tokens max, 400 overlap, so most articles stay whole. The logged chunk count is an estimate.

**Daily job:** DigitalOcean, once a day. [Last run log](docs/job-log.png)

## Assistant answer: _How do I add a YouTube video?_

[Screenshot of the answer](docs/answer.png)

**Known limitation:** citations appear as file names (`<articleId>-<sha256>.md`) and the reply prints no `Article URL:` lines, even with 4096-token chunks.
