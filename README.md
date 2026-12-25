# Kestrel

A support chatbot that answers from help-center articles and cites them.

    Zendesk API -> job (Python) -> server (NestJS) -> Postgres + pgvector
                                      |      \-> z.ai (GLM-4.7-Flash, free)
                           web (React + Vite) <- SSE

## Setup and run

    cp .env.sample .env            # put your z.ai key in ZAI_API_KEY (empty = demo mode)
    docker compose up -d --build   # http://localhost:8080
    docker compose run --rm job    # scrape and upload; run again to see "skipped"

The job alone, once, exit code 0 on success:

    docker build -t sync job
    docker run --rm -e API_KEY=<INGEST_API_KEY> -e API_URL=<server url> sync

Without Docker: `npm ci && npm run dev` in `server/` (needs Postgres with pgvector) and in `web/`;
`pip install -r requirements.txt && python main.py` in `job/`.

## How it works

- **Scrape.** Zendesk API, HTML to Markdown, one `<id>-<slug>.md` per article. Headings, code, tables and
  relative links are kept; in-page links follow the headings; note boxes become quotes; spacers and scripts go.
- **Delta.** The sha256 of each Markdown file is compared with the hash the server stores, and only new or changed
  articles are uploaded. Logs `added / updated / skipped / removed` and the files and chunks embedded.
- **Chunking.** Split at headings, then pack whole blocks up to 1,200 characters (about 300 tokens) with a 150-character
  overlap. Each chunk is embedded with its "Article > Section" path, so it keeps its context.
- **Retrieval.** `multilingual-e5-small` runs inside the server (free, no key, matches Vietnamese questions to English
  articles). Vector and full-text results are merged with reciprocal rank fusion.
- **Citations.** An `Article URL:` the model writes is shown only if that article was really retrieved.

## Daily job

`.github/workflows/daily-sync.yml` runs every day. Logs and Markdown of each run: **TODO: link to your Actions page**

## Tests

`pytest` in `job/`, `npm test` in `server/` (needs Postgres) and `web/`, `npm run e2e` in `web/` (needs the running app).

## Screenshot

**TODO: add a screenshot of "How do I add a YouTube video?" answered with your key.**

## Limits

One server instance (replies in progress live in memory). No login: a random id in the browser owns its conversations.
