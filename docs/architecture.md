# Architecture

```mermaid
flowchart LR
  Visitor --> Widget[Shadow DOM widget]
  Customer --> Dashboard
  Dashboard --> Auth[Session auth]
  Dashboard --> Crawl[Crawler]
  Crawl --> Extract[Cheerio extraction/chunking]
  Extract -. insufficient static content .-> Browser[Opt-in Playwright worker]
  Browser --> Extract
  Extract --> Embed[Gemini embeddings]
  Embed --> PG[(PostgreSQL + pgvector)]
  Widget --> Chat[Chat API]
  API[Direct API] --> Chat
  Chat --> Quota[Atomic usage reservation]
  Chat --> EmbedQ[Query embedding]
  EmbedQ --> PG
  PG --> Context[Scoped context]
  Context --> LLM[Gemini chat]
  LLM --> Chat
```

Tenant boundaries are enforced by user ownership of websites, API-key scope,
widget-token scope, and `userId + websiteId` retrieval filters. Prisma handles
relational queries; parameterized raw SQL is used for pgvector and counters.

The crawler runs in bounded Vercel Function batches dispatched by Vercel
Schedules. Durable CrawlJob rows, checkpoints, and leases let later invocations
resume interrupted work without a separate worker service.

Browser rendering is opt-in and disabled by default. Local Playwright rendering
uses a bounded DOM-stability and network-quiet settle phase before capturing
HTML. The settle window is controlled by `INGESTION_RENDER_SETTLE_MS` and is
still bounded by the overall renderer timeout.
is intended for development or a dedicated worker process; it must not run
inside Vercel serverless functions. A future remote renderer can implement the
same `BrowserRenderer` interface without changing extraction or persistence.
