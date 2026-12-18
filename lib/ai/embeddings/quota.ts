import { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../db";

const EMBEDDING_TOKENS_PER_MINUTE_BUDGET = 24_000;
const ADVISORY_LOCK_NAMESPACE = 1_196_573_266;
const ADVISORY_LOCK_KEY = 1_835_101_793;

function estimatedTokens(text: string) {
  return Math.max(1, Math.ceil(text.length / 3));
}

/** A transaction-scoped Postgres lock coordinates embedding calls across worker instances. */
export async function withEmbeddingQuota<T>(text: string, signal: AbortSignal | undefined, request: () => Promise<T>): Promise<T> {
  const paceSeconds = estimatedTokens(text) / (EMBEDDING_TOKENS_PER_MINUTE_BUDGET / 60);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_NAMESPACE}, ${ADVISORY_LOCK_KEY})`);
    if (signal?.aborted) throw signal.reason ?? new DOMException("Embedding request aborted", "AbortError");
    try {
      return await request();
    } finally {
      if (!signal?.aborted)
        await tx.$executeRaw(Prisma.sql`SELECT pg_sleep(${paceSeconds}::double precision)`);
    }
  }, { maxWait: 30_000, timeout: 60_000 });
}
