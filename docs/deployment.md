# Deployment

Use PostgreSQL with pgvector and configure two TLS PostgreSQL connection
strings. Set `DATABASE_URL` to Neon’s pooled connection for application runtime
traffic. Set `DIRECT_URL` to Neon’s direct connection for Prisma CLI migrations.
`lib/db.ts` passes `DATABASE_URL` to the PostgreSQL adapter; Prisma CLI reads
`DIRECT_URL` from `prisma7.config.ts`. Run migrations with:

```bash
npx prisma migrate deploy
npx prisma generate
```

The initial migration enables the `vector` extension, and the Prisma schema
continues to declare `Document.embedding` as `Unsupported("vector(3072)")?`.
Keep the embedding provider at 3072 dimensions to match the database column.
The `20261218120000_durable_crawl_checkpoints` migration adds a child
`CrawlTask` table with cascading deletion; it does not rewrite existing
  `CrawlJob` rows. Apply it through Prisma CLI using `DIRECT_URL` before deploying
  the checkpoint-aware worker.
The `20261219120000_ingestion_safety_constraints` migration adds the persisted
robots policy and a PostgreSQL partial unique index allowing at most one
`QUEUED` or `RUNNING` crawl job per website. Prisma cannot represent that
partial unique index in `schema.prisma`. Before applying it, check for existing
active duplicates and resolve them deliberately; the migration fails without
changing those rows if duplicates exist:

```sql
SELECT "websiteId", COUNT(*)
FROM "CrawlJob"
WHERE "status" IN ('QUEUED', 'RUNNING')
GROUP BY "websiteId"
HAVING COUNT(*) > 1;
```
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

- `DATABASE_URL` (required): Neon pooled PostgreSQL URL with TLS. The worker and
  Vercel app must point to the same database.
- `DIRECT_URL` is not needed by the Railway worker. Configure it in the
  migration/deployment environment used to run Prisma CLI commands; it should
  be Neon’s direct, non-pooled connection with TLS.
- `FREELLMAPI_API_KEY` (required): credential for the embedding gateway.
- `AI_EMBEDDING_MODEL` (required): use `gemini-embedding-001`, which must return
  3072-dimensional vectors.
- `FREELLMAPI_BASE_URL` (optional): production-reachable FreeLLMAPI-compatible
  base URL. If omitted, the application uses `https://freellmapi.co/v1`.
- `INGESTION_RENDERING_ENABLED`: keep `false`. Local Playwright rendering is
  disabled until browser requests can be pinned to the IPs validated by the
  SSRF checks. The remote renderer adapter is also a placeholder and is not
  available for production use.
- `INGESTION_WORKER_MAX_JOBS`, `INGESTION_WORKER_MAX_DURATION_MS`, and
  `INGESTION_WORKER_MAX_WORK_UNITS`: optional bounds for one worker batch;
  defaults are 10 claims, 60 seconds, and 10 work units per claim.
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
expired leases are requeued with bounded exponential backoff. Each job stores
durable page, sitemap, feed, and chunk tasks in `CrawlTask`; completed page
discovery and document chunks survive worker restarts. Chunk payload copies
are cleared after their document checkpoint commits. Failed jobs retry up to
five failures using bounded exponential backoff, after which the job is marked
`FAILED`. SIGTERM
and SIGINT stop new claims and allow the active job to finish; if the platform
terminates it before completion, lease recovery will retry the job.

The Vercel production app and Railway worker cannot enable local Playwright.
Keep `INGESTION_RENDERING_ENABLED=false`; local opt-in currently throws because
`route.continue()` does not pin Chromium to the DNS-validated address. Add
rendering only with an implementation that pins every navigation and subresource
request, or with a separately secured renderer service.

JavaScript rendering is disabled by default. For local development, install
the package and Chromium with:

```bash
npm install
npx playwright install chromium
```

Installing Chromium is not sufficient to enable rendering. Keep the setting
false until IP pinning is implemented and verified.

The local renderer waits for a bounded DOM-stability and network-quiet window
before capturing HTML. Configure this with `INGESTION_RENDER_SETTLE_MS` (default
1500 ms, maximum 30000 ms). The overall render timeout remains authoritative;
the renderer never waits indefinitely and does not require `networkidle`.
That worker must run with network-level egress restrictions or a secure
SSRF-blocking proxy, and a
remote renderer adapter configured only after its endpoint and authentication
contract are defined.

The batch deadline is an admission deadline passed to DNS, robots, page,
sitemap, feed, and embedding network operations. DNS APIs cannot cancel an
underlying resolver call, so a timed-out lookup may finish in Node's resolver
pool after the worker has stopped waiting. An interrupted unit remains pending
and continues on a later claim. External embedding requests are at-least-once:
the FreeLLMAPI documentation describes `Idempotency-Key` for chat completions,
not embeddings, so the worker does not send that unsupported key or claim
exactly-once provider execution. A crash after an embedding response but before
its checkpoint is committed can cause that chunk to be embedded again.
