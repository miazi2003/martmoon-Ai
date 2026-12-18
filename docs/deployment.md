# Vercel Demo Deployment

## Architecture

The Next.js application and bounded ingestion processor run on Vercel. Ingestion
requests create durable `CrawlJob` rows; the secured Cron route processes at most
one job and one checkpointed work unit per POST by calling the existing
`processWorkerBatch()` implementation. PostgreSQL `FOR UPDATE SKIP LOCKED`, job
leases, checkpoints, and retry handling remain the concurrency and recovery
mechanisms. No separate worker service or external queue is required.

The route is `POST /api/cron/ingestion`, has a 60-second Vercel Function limit,
and uses a 58-second worker batch budget with an 8-second shutdown margin. If a
request is interrupted, existing job checkpoints and lease recovery allow work
to continue on a later invocation.

No scheduled entry is included in `vercel.json`. The endpoint remains manually
triggerable for demos. Vercel's legacy Cron configuration calls routes with GET,
which is intentionally unsupported here because this endpoint accepts POST
only. Vercel documents Hobby Cron as at most once per day; do not treat it as a
frequent queue poller. If recurring execution is needed later, choose a supported
Vercel scheduling mechanism and preserve POST authentication and bounded
execution.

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
| `DATABASE_URL` | Required at runtime. Neon pooled PostgreSQL URL with TLS. Used by the Next.js Prisma adapter. |
| `DIRECT_URL` | Required for Prisma CLI migration commands. Neon direct, non-pooled URL with TLS. `prisma7.config.ts` uses this value. |
| `SESSION_SECRET` | Required for dashboard sessions; use a unique random value of at least 32 characters. |
| `WIDGET_TOKEN_SECRET` | Required for website-scoped widget tokens; use a different random value of at least 32 characters. |
| `CRON_SECRET` | Required by the ingestion route; use an independent random value of at least 32 characters. Never put it in client code. |
| `NEXT_PUBLIC_APP_URL` | Required in production. Set the canonical public HTTPS origin, such as `https://app.example.com`; production rejects missing, HTTP, and localhost values. |
| `AI_CHAT_PROVIDER` | `gemini` or `freellmapi`; defaults to `gemini`. |
| `GOOGLE_API_KEY` | Required when `AI_CHAT_PROVIDER=gemini`. |
| `AI_CHAT_MODEL` | Optional Gemini model override; the code's default is used when unset. |
| `FREELLMAPI_API_KEY` | Required for embeddings and when FreeLLMAPI is the chat provider. |
| `FREELLMAPI_BASE_URL` | Optional; must point to an externally reachable HTTPS endpoint in production. The adapter calls `POST {baseUrl}/embeddings` with OpenAI-compatible `model` and `input` fields and reads `data[0].embedding`. A local `127.0.0.1` service cannot be reached from Vercel. |
| `FREELLMAPI_CHAT_MODEL` | Optional chat model override when using FreeLLMAPI. |
| `AI_EMBEDDING_MODEL` | Required. Keep `gemini-embedding-001` to match the existing `vector(3072)` column. The project does not change the configured model or dimensions. |

The production embedding adapter expects an OpenAI-compatible embeddings
endpoint. Configure a production-reachable provider URL and verify that the
provider account supports this request and returns 3072-dimensional vectors
before the demo. No provider request or credential validation is performed at
build time.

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
4. Configure the selected chat provider's server-side key and verify the
   FreeLLMAPI embedding endpoint is externally reachable and returns the
   configured 3072-dimensional embedding model.
5. Deploy the Vercel project and confirm the dashboard loads over HTTPS.
6. Add a website in the dashboard and start ingestion. Confirm the job appears
   as queued/running and dashboard polling updates its lifecycle.
7. POST to `/api/cron/ingestion` with the bearer secret. Repeat bounded
   invocations as needed until the job is completed; verify documents appear in
   the website details page.
8. Confirm an unauthenticated POST returns 401 and a GET returns 405.
9. Copy the generated widget script into a page hosted on the target website.
   Load that page, send a question answerable by ingested content, and confirm a
   real chat response is returned.
10. Keep local Playwright rendering disabled in production. The secure external
    renderer is not configured by this project.
