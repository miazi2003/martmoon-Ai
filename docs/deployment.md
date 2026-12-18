# Vercel Demo Deployment

## Architecture

The Next.js application and bounded ingestion processor run on Vercel. Ingestion
requests create durable `CrawlJob` rows; the secured Schedule path processes at
most one job and one checkpointed work unit per POST by calling the existing
`processWorkerBatch()` implementation. PostgreSQL `FOR UPDATE SKIP LOCKED`, job
leases, checkpoints, and retry handling remain the concurrency and recovery
mechanisms. No separate worker service or external queue is required.

The route is `POST /api/cron/ingestion`, has a 60-second Vercel Function limit,
and uses a 58-second worker batch budget with an 8-second shutdown margin. If a
request is interrupted, existing job checkpoints and lease recovery allow work
to continue on a later invocation. `vercel.json` schedules this path every 15
minutes using Vercel Schedules; the path checks the configured `CRON_SECRET`
before processing. Hobby runs the schedule within a 15-minute jitter window and
includes up to 5,000 schedule runs per billing period. Manual POST triggering
remains available for demos.

When static HTML has too little content, the Cron function starts the bundled
Linux Chromium build from `@sparticuz/chromium`. It does not need a browser
service, browser account, API token, or separate worker. Local development and
the standalone worker use the installed Playwright browser. Both use the same
intercepted request path: only same-origin HTTP(S) GET requests allowed by the
crawl's cached robots policy are served, and each outbound request is fetched
through DNS validation, public-IP checks, redirect checks, and pinned-IP
connections. Cross-origin requests, WebSockets, service workers, and non-GET
requests are blocked. Per-render request, byte, and time limits apply.

## Vercel project setup

1. Import this repository into Vercel with the repository root as the project
   root and Next.js as the framework preset.
2. Keep the default build command, `npm run build`. It runs `prisma generate`
   before `next build`; it does not apply migrations.
3. Set the environment variables below in the Vercel Production environment.
   Use Preview variables only when testing against an isolated preview database
   and separate preview secrets.
4. Deploy from Vercel after the migration and environment prerequisites are
   ready. Deployment is a manual release action; this project does not deploy
   itself.

## Environment variables

Set secrets in Vercel's environment-variable settings. `.env.example` contains
placeholders only.

| Variable | Requirement |
| --- | --- |
| `DATABASE_URL` | Required at runtime. Prisma Postgres pooled PostgreSQL URL with `sslmode=verify-full`. Used by the Next.js Prisma adapter. |
| `DIRECT_URL` | Required for Prisma CLI migration commands. Prisma Postgres direct, non-pooled URL with `sslmode=verify-full`. `prisma7.config.ts` uses this value. |
| `SESSION_SECRET` | Required for dashboard sessions; use a unique random value of at least 32 characters. |
| `WIDGET_TOKEN_SECRET` | Required for website-scoped widget tokens; use a different random value of at least 32 characters. |
| `CRON_SECRET` | Required by the ingestion route; use an independent random value of at least 32 characters. Never put it in client code. |
| `NEXT_PUBLIC_APP_URL` | Required in production. Set the canonical public HTTPS origin, such as `https://app.example.com`; production rejects missing, HTTP, and localhost values. |
| `AI_CHAT_PROVIDER` | Must be `gemini`; defaults to `gemini`. |
| `GOOGLE_API_KEY` | Required for both Gemini chat and embeddings. |
| `INGESTION_RENDERING_ENABLED` | Optional; defaults to enabled on Vercel and disabled elsewhere unless set to `true`. Set to `false` to disable browser rendering. |
| `INGESTION_RENDER_TIMEOUT_MS` | Optional per-render limit; defaults to 15 seconds and is clipped to the current worker batch deadline. |
| `INGESTION_RENDER_MAX_RESPONSE_BYTES` | Optional per-response cap; defaults to 2,000,000 bytes. |
| `INGESTION_RENDER_MAX_REQUESTS` | Optional browser request cap per rendered page; defaults to 32. |
| `INGESTION_RENDER_MAX_TOTAL_RESPONSE_BYTES` | Optional total fetched bytes cap per rendered page; defaults to 8,000,000 bytes. |
| `INGESTION_RENDER_SETTLE_MS` | Optional DOM stability observation; defaults to 1,500 milliseconds. |
| `AI_CHAT_MODEL` | Optional Gemini model override; the code's default is used when unset. |
| `PORTFOLIO_DEMO_WEBSITE_ID` | Optional website ID for the public `/demo` chat page. |
| `PORTFOLIO_DEMO_USER_ID` | Optional owner user ID paired with the demo website. Requests are scoped to this pair. |
Chat and document/query embeddings use Google's Gemini API and the same
`GOOGLE_API_KEY`. The embedding model and 3072 dimensions are fixed in code to
match the existing vector column. No provider request or credential validation
is performed at build time.

## Prisma Postgres and migrations

The Next.js runtime uses pooled `DATABASE_URL`; Prisma CLI uses direct
`DIRECT_URL`. Set both in the environment from which you run Prisma CLI commands.
The initial migration enables pgvector and creates `Document.embedding` as
`vector(3072)`; the ingestion migrations add durable job/checkpoint structures
and the active-job partial unique index.

Check migration status and review pending SQL before release. After the
pre-migration duplicate-job check in the migration notes is clear, apply pending
migrations from a trusted release environment with:

```bash
npx prisma migrate deploy
```

The Vercel build only generates Prisma Client. It never runs `migrate deploy`,
`db push`, or any schema/data write. Do not use `DATABASE_URL` for migrations.

## Triggering ingestion manually

From PowerShell, after setting `NEXT_PUBLIC_APP_URL` and `CRON_SECRET` in the
shell (or loading them from a secure local environment), send a POST:

```powershell
Invoke-RestMethod -Method Post `
  -Uri "$env:NEXT_PUBLIC_APP_URL/api/cron/ingestion" `
  -Headers @{ Authorization = "Bearer $env:CRON_SECRET" }
```

The endpoint returns aggregate job counts and duration, not job content or
secrets. Missing/invalid authorization or an unset `CRON_SECRET` returns HTTP
401; missing database/provider configuration returns a generic HTTP 503. A
processor infrastructure failure returns a generic HTTP 500. The route does
not use dashboard cookies or user authentication.

## Demo verification checklist

1. Confirm production `DATABASE_URL` and migration-only `DIRECT_URL` point to the
   same Prisma Postgres database, with the pooled/direct connection types set
   correctly.
2. Confirm all reviewed migrations are applied and `vector(3072)` exists.
3. Set independent production values for `SESSION_SECRET`,
   `WIDGET_TOKEN_SECRET`, and `CRON_SECRET`; set the public HTTPS
   `NEXT_PUBLIC_APP_URL`.
4. Configure `GOOGLE_API_KEY` for Gemini chat and embeddings.
5. In Vercel Project Settings, select a Node.js runtime supported by
   `@sparticuz/chromium` (22.17 or later; Node 24 or 26 are supported). The
   Next.js config includes the Chromium binary in the `/api/cron/ingestion`
   function bundle. The function must remain on the Node.js runtime.
6. Leave `INGESTION_RENDERING_ENABLED` unset for automatic Vercel rendering, or
   set it to `true`. Do not set `INGESTION_RENDERING_MODE=local` in Vercel;
   Vercel always selects its bundled Linux Chromium.
7. Deploy the Vercel project and confirm the dashboard loads over HTTPS.
8. Add a website in the dashboard and start ingestion. Confirm the job appears
   as queued/running and dashboard polling updates its lifecycle.
9. POST to `/api/cron/ingestion` with the bearer secret. Repeat bounded
   invocations as needed until the job is completed; verify documents appear in
   the website details page.
10. Confirm an unauthenticated POST returns 401 and a GET returns 405.
11. Copy the generated widget script into a page hosted on the target website.
   Load that page, send a question answerable by ingested content, and confirm a
   real chat response is returned.
