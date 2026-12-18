# Deployment

Use PostgreSQL with pgvector and a TLS `DATABASE_URL`. Deploy migrations with:

```bash
npx prisma migrate deploy
npx prisma generate
```

The initial migration enables `vector`; `Document.embedding` is `vector(3072)`.
Copy `.env.example` and configure all values, including `NEXT_PUBLIC_APP_URL`
for dashboard-generated widget snippets. Use distinct random 32+ character
secrets for `SESSION_SECRET` and `WIDGET_TOKEN_SECRET`. The development
`http://127.0.0.1:31415/v1` FreeLLMAPI endpoint is not production-ready; use a
production-reachable provider endpoint. Keep provider keys server-only.

Keep `AI_EMBEDDING_MODEL=gemini-embedding-001`; changing it requires planned
re-embedding. Build and start with:

```bash
npm install
npm run build
npm run start
```

Customers copy the generated `/widget.js` script from the dashboard into their
site before `</body>`. Payment processing and distributed rate limiting are
not implemented.

## Railway ingestion worker

The Vercel app only creates a `QUEUED` `CrawlJob` and returns its ID. Run the
independent worker from the same repository on Railway. Apply the checked-in
Prisma migrations to the Neon database before starting either service; do not
run production migrations from the worker at startup.

Configure a Railway service from the repository root. Set the build command to
`npm ci && npx prisma generate`, and the start command to `npm run worker`.
Keep these variables in Railway's secret manager:

- `DATABASE_URL` (required): Neon PostgreSQL URL with TLS. The worker and Vercel app
  must point to the same database.
- `FREELLMAPI_API_KEY` (required): credential for the embedding gateway.
- `AI_EMBEDDING_MODEL` (required): use `gemini-embedding-001`, which must return
  3072-dimensional vectors.
- `FREELLMAPI_BASE_URL` (optional): production-reachable FreeLLMAPI-compatible
  base URL. If omitted, the application uses `https://freellmapi.co/v1`.
- `INGESTION_RENDERING_ENABLED`: do not enable on Railway. Local Playwright is
  restricted to non-production development; use a separately secured renderer
  service for production rendering.
- The `INGESTION_MAX_*`, `INGESTION_DELAY_MS`, and
  `INGESTION_MIN_CONTENT_CHARACTERS` variables are optional crawl tuning
  settings; defaults are defined in `lib/ingestion/crawl-config.ts`.

`tsx` is a runtime dependency for the TypeScript worker entry point at
`worker/index.ts`. The package script is the production start command:

```bash
npm run worker
```

Worker replicas coordinate through a PostgreSQL atomic claim
using `FOR UPDATE SKIP LOCKED`. A 60-second lease is renewed by heartbeat;
expired leases are reclaimed. Failed jobs retry up to five attempts using
bounded exponential backoff, after which the job is marked `FAILED`. SIGTERM
and SIGINT stop new claims and allow the active job to finish; if the platform
terminates it before completion, lease recovery will retry the job.

The Vercel production app and Railway worker cannot enable local Playwright.
Keep `INGESTION_RENDERING_ENABLED=false` in production; use a separately secured
renderer service before adding production rendering support.

JavaScript rendering is disabled by default. For local development, install
the package and Chromium with:

```bash
npm install
npx playwright install chromium
```

Then, in local development only, set `INGESTION_RENDERING_ENABLED=true`.
The local renderer validates public URLs and restricts browser requests to the
same origin. Production rendering requires a separately secured renderer

The local renderer waits for a bounded DOM-stability and network-quiet window
before capturing HTML. Configure this with `INGESTION_RENDER_SETTLE_MS` (default
1500 ms, maximum 30000 ms). The overall render timeout remains authoritative;
the renderer never waits indefinitely and does not require `networkidle`.
That worker must run with network-level egress restrictions or a secure
SSRF-blocking proxy, and a
remote renderer adapter configured only after its endpoint and authentication
contract are defined.
