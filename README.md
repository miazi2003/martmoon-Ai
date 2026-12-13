# Web Agent SaaS

Free-first, multi-tenant RAG chatbot SaaS. Customers register, connect a
website, crawl and embed its content, and expose a tenant-scoped assistant
through a direct API or embeddable widget.

## Quick start

1. Copy `.env.example` to `.env` and set real secrets. Never commit `.env`.
2. Use PostgreSQL with the pgvector extension.
3. Run `npm install`.
4. Run `npx prisma migrate deploy` and `npx prisma generate`.
5. Run `npm run dev`.

Verification commands:

```bash
npm test
npx tsc --noEmit
npx prisma validate
npm run lint
npm run build
```

## System overview

Password authentication uses scrypt and signed HTTP-only cookies. Every website,
document, conversation, API key, widget token, retrieval query, and usage
counter is tenant-scoped. The crawler uses SSRF-safe pinned-IP requests. Content
is cleaned, chunked, embedded with fixed `gemini-embedding-001` 3072-dimensional
vectors, and searched with pgvector cosine distance. Chat answers use only
retrieved website context.

Direct API keys are hashed and shown once. Widgets use separate signed tokens
and exact-origin validation. Quotas are reserved atomically and idempotently;
subscription plans currently change limits only and do not process payments.

Read [docs/architecture.md](docs/architecture.md),
[docs/security.md](docs/security.md), and
[docs/deployment.md](docs/deployment.md) before deployment.
