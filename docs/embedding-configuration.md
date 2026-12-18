# Embedding configuration

The vector store uses one fixed embedding model for all documents and queries:

- Provider: Google Gemini API
- Model: `gemini-embedding-001`
- Dimension: `3072`
- Endpoint: `models/gemini-embedding-001:embedContent`
- Document task type: `RETRIEVAL_DOCUMENT`
- Query task type: `RETRIEVAL_QUERY`
- Authentication: the same `GOOGLE_API_KEY` used for Gemini chat

The `Document.embedding` field is represented in Prisma as
`Unsupported("vector(3072)")`. Prisma Client does not expose vector operators,
so similarity search must use parameterized SQL through the existing PostgreSQL
connection. Never interpolate user input into the query:

```sql
SELECT id, "sourceUrl", content,
       1 - (embedding <=> $1::vector) AS similarity
FROM "Document"
WHERE "websiteId" = $2
  AND embedding IS NOT NULL
ORDER BY embedding <=> $1::vector
LIMIT $3;
```

The embedding model and dimension match the existing `vector(3072)` column.
No vector data or schema migration is needed for this provider change. The
application requests 3072 dimensions for both persisted documents and queries.
The embedding model must not be changed for existing data without a deliberate
re-embedding migration.
