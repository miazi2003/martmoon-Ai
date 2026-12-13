# Embedding configuration

The vector store uses one fixed embedding model for all documents and queries:

- Provider: FreeLLMAPI
- Model: `gemini-embedding-001`
- Dimension: `3072`
- Endpoint: `/v1/embeddings`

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

The embedding model must not be changed for existing data without a deliberate
re-embedding migration.
