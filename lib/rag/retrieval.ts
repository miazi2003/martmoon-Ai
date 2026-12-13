import { Prisma } from "../../generated/prisma/client";
import { FreeLLMAPIEmbeddingProvider } from "../ai/embeddings/freellmapi";
import { prisma } from "../db";
import { logChatDiagnostic } from "../observability/diagnostics";

const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 3072;
const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 20;
const DEFAULT_THRESHOLD = 0.2;

export type RetrievalOptions = {
  topK?: number;
  similarityThreshold?: number;
  requestId?: string;
};
export type RetrievedChunk = {
  id: string;
  content: string;
  sourceUrl: string;
  title: string | null;
  similarity: number;
  metadata: unknown;
};

export function normalizeRetrievalOptions(options: RetrievalOptions = {}) {
  const topK = options.topK ?? DEFAULT_TOP_K;
  const similarityThreshold = options.similarityThreshold ?? DEFAULT_THRESHOLD;
  if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K)
    throw new Error(`topK must be an integer between 1 and ${MAX_TOP_K}`);
  if (
    !Number.isFinite(similarityThreshold) ||
    similarityThreshold < -1 ||
    similarityThreshold > 1
  )
    throw new Error("similarityThreshold must be between -1 and 1");
  return { topK, similarityThreshold };
}

export async function retrieveRelevantChunks(
  userId: string,
  websiteId: string,
  query: string,
  options: RetrievalOptions = {},
): Promise<RetrievedChunk[]> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) throw new Error("Query must not be empty");
  const { topK, similarityThreshold } = normalizeRetrievalOptions(options);
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId },
    select: { id: true },
  });
  if (!website) throw new Error("Website not found");
  const embeddingProvider = new FreeLLMAPIEmbeddingProvider();
  if (embeddingProvider.model !== EMBEDDING_MODEL)
    throw new Error("Embedding model mismatch");
  let embedding;
  try {
    embedding = await embeddingProvider.embed(normalizedQuery);
  } catch (error) {
    if (options.requestId)
      logChatDiagnostic("query_embedding", options.requestId, error, {
        provider: embeddingProvider.name,
        model: embeddingProvider.model,
      });
    throw error;
  }
  if (
    embedding.model !== EMBEDDING_MODEL ||
    embedding.vector.length !== EMBEDDING_DIMENSIONS
  )
    throw new Error("Embedding model or dimension mismatch");
  const vector = `[${embedding.vector.join(",")}]`;
  try {
    return await prisma.$queryRaw<RetrievedChunk[]>(Prisma.sql`
    SELECT "id", "content", "sourceUrl", "title", "metadata",
           1 - ("embedding" <=> ${vector}::vector) AS "similarity"
    FROM "Document"
    WHERE "websiteId" = ${website.id}
      AND "embedding" IS NOT NULL
      AND 1 - ("embedding" <=> ${vector}::vector) >= ${similarityThreshold}
    ORDER BY "embedding" <=> ${vector}::vector ASC
    LIMIT ${topK}
    `);
  } catch (error) {
    if (options.requestId) logChatDiagnostic("vector_retrieval", options.requestId, error);
    throw error;
  }
}

export function buildRetrievedContext(
  chunks: RetrievedChunk[],
  maxCharacters = 12_000,
): string {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 1)
    throw new Error("maxCharacters must be a positive integer");
  return chunks
    .reduce((context, chunk) => {
      const entry = `Source: ${chunk.sourceUrl}\n${chunk.content}\n\n`;
      return context.length + entry.length <= maxCharacters
        ? context + entry
        : context;
    }, "")
    .trim();
}
