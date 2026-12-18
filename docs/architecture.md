# Architecture

```mermaid
flowchart LR
  Visitor --> Widget[Shadow DOM widget]
  Customer --> Dashboard
  Dashboard --> Auth[Session auth]
  Dashboard --> Crawl[Crawler]
  Crawl --> Extract[Cheerio extraction/chunking]
    Extract -. insufficient static content .-> Browser[Secure Playwright renderer]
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

Browser rendering is enabled by default on Vercel and only starts when static
HTML has too little usable content. Vercel uses the bundled Linux Chromium
binary; local development and the standalone worker use the local Playwright
browser. Chromium requests are intercepted and fetched through the existing
same-origin, robots-aware, DNS-validated, IP-pinned HTTP client. WebSockets,
service workers, cross-origin requests, and non-GET methods are blocked.
Request count, response bytes, total fetched bytes, DOM settling, and the worker
deadline all bound a rendering attempt. Render failures use normal durable job
retry handling. The embedding provider remains Gemini with the existing
3072-dimensional vector contract.
