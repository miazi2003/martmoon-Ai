import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { AIProviderError } from "../ai/errors";

export type ClaimedCrawlJob = { id: string; websiteId: string; userId: string; leaseToken: string; attempts: number; maxAttempts: number };
export class PermanentIngestionError extends Error {}
export class LostCrawlLeaseError extends Error {}

export const CRAWL_JOB_LEASE_MS = 60_000;
export const CRAWL_JOB_MAX_ATTEMPTS = 5;
export const CRAWL_JOB_RETRY_BASE_MS = 5_000;
export const CRAWL_JOB_RETRY_MAX_MS = 5 * 60_000;

export function retryDelayMs(attempt: number, random = Math.random()) {
  const exponential = Math.min(CRAWL_JOB_RETRY_MAX_MS, CRAWL_JOB_RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1));
  const jitter = 0.75 + Math.max(0, Math.min(1, random)) * 0.5;
  return Math.min(CRAWL_JOB_RETRY_MAX_MS, Math.floor(exponential * jitter));
}

/** A claim is a short atomic update. SKIP LOCKED coordinates overlapping workers. */
export async function claimCrawlJob(now = new Date()): Promise<ClaimedCrawlJob | null> {
  const leaseToken = crypto.randomUUID();
  const leaseExpiresAt = new Date(now.getTime() + CRAWL_JOB_LEASE_MS);
  const claimed = await prisma.$queryRaw<ClaimedCrawlJob[]>(Prisma.sql`
    WITH candidate AS (
      SELECT "id" FROM "CrawlJob"
      WHERE "status" = 'QUEUED'::"CrawlStatus"
        AND "attempts" < "maxAttempts"
        AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now})
      ORDER BY "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE "CrawlJob" AS job
    SET "status" = 'RUNNING'::"CrawlStatus",
        "leaseToken" = ${leaseToken},
        "leaseExpiresAt" = ${leaseExpiresAt},
        "heartbeatAt" = ${now},
        "startedAt" = COALESCE(job."startedAt", ${now}),
        "completedAt" = NULL
    FROM candidate
    WHERE job."id" = candidate."id"
    RETURNING job."id", job."websiteId", job."attempts", job."maxAttempts",
      ${leaseToken}::text AS "leaseToken",
      (SELECT "userId" FROM "Website" WHERE "Website"."id" = job."websiteId") AS "userId"
  `);
  return claimed[0]?.userId ? claimed[0] : null;
}

export async function heartbeatCrawlJob(job: ClaimedCrawlJob, now = new Date()) {
  const result = await prisma.crawlJob.updateMany({
    where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken, leaseExpiresAt: { gt: now } },
    data: { heartbeatAt: now, leaseExpiresAt: new Date(now.getTime() + CRAWL_JOB_LEASE_MS) },
  });
  return result.count === 1;
}

export async function recordCrawlJobFailure(job: ClaimedCrawlJob, error: unknown, now = new Date(), random = Math.random()) {
  const rawMessage = error instanceof Error ? error.message : "";
  const errorMessage = rawMessage === "No crawlable content found"
    ? rawMessage
    : error instanceof AIProviderError
      ? "Embedding provider unavailable; retry scheduled."
      : error instanceof PermanentIngestionError
        ? "Website ingestion cannot continue."
        : "Website ingestion failed; retry scheduled.";
  const nextAttempt = job.attempts + 1;
  const terminal = error instanceof PermanentIngestionError || rawMessage === "No crawlable content found" || nextAttempt >= job.maxAttempts;
  const updated = await prisma.crawlJob.updateMany({
    where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken, leaseExpiresAt: { gt: now } },
    data: {
      status: terminal ? "FAILED" : "QUEUED",
      attempts: nextAttempt,
      errorMessage,
      completedAt: terminal ? now : null,
      nextRetryAt: terminal ? null : new Date(now.getTime() + Math.max(
        retryDelayMs(nextAttempt, random),
        error instanceof AIProviderError ? error.retryAfterMs ?? 0 : 0,
      )),
      leaseToken: null,
      leaseExpiresAt: null,
      heartbeatAt: null,
    },
  });
  if (updated.count && terminal) await prisma.website.updateMany({ where: { id: job.websiteId, userId: job.userId, status: "CRAWLING" }, data: { status: "ERROR" } });
  return updated.count === 1;
}

/** Move expired leases back to QUEUED with failure backoff; exhausted jobs become terminal. */
export async function recoverExpiredCrawlJobs(now = new Date(), limit = 25) {
  const expired = await prisma.$queryRaw<Array<{ id: string; websiteId: string; userId: string | null; status: "QUEUED" | "FAILED" }>>(Prisma.sql`
    WITH expired AS (
      SELECT "id" FROM "CrawlJob"
      WHERE "status" = 'RUNNING'::"CrawlStatus"
        AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now}::timestamp(3))
      ORDER BY "leaseExpiresAt" ASC NULLS FIRST
      FOR UPDATE SKIP LOCKED
      LIMIT ${limit}
    )
    UPDATE "CrawlJob" AS job
    SET "attempts" = job."attempts" + 1,
        "status" = CASE WHEN job."attempts" + 1 >= job."maxAttempts" THEN 'FAILED'::"CrawlStatus" ELSE 'QUEUED'::"CrawlStatus" END,
        "completedAt" = CASE WHEN job."attempts" + 1 >= job."maxAttempts" THEN ${now}::timestamp(3) ELSE NULL END,
        "errorMessage" = CASE WHEN job."attempts" + 1 >= job."maxAttempts" THEN 'Worker lease expired after maximum attempts' ELSE 'Worker execution expired; retry scheduled' END,
        "nextRetryAt" = CASE WHEN job."attempts" + 1 >= job."maxAttempts" THEN NULL
          ELSE ${now}::timestamp(3) + (LEAST(300000, 5000 * POWER(2, GREATEST(0, job."attempts"))) * INTERVAL '1 millisecond') END,
        "leaseToken" = NULL, "leaseExpiresAt" = NULL, "heartbeatAt" = NULL
    FROM expired
    WHERE job."id" = expired."id"
    RETURNING job."id", job."websiteId",
      (SELECT "userId" FROM "Website" WHERE "Website"."id" = job."websiteId") AS "userId", job."status"::text AS "status"
  `);
  for (const job of expired)
    if (job.status === "FAILED" && job.userId) await prisma.website.updateMany({ where: { id: job.websiteId, userId: job.userId, status: "CRAWLING" }, data: { status: "ERROR" } });
  return expired.length;
}
