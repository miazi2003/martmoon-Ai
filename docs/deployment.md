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
site before `</body>`. Payment processing, durable crawling, distributed rate
limiting, and live concurrency verification are not implemented.
