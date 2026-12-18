import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";

export type ClaimedCrawlJob = { id: string; websiteId: string; userId: string; leaseToken: string; attempts: number; maxAttempts: number };

export const CRAWL_JOB_LEASE_MS = 60_000;
export const CRAWL_JOB_MAX_ATTEMPTS = 5;
export const CRAWL_JOB_RETRY_BASE_MS = 5_000;
export const CRAWL_JOB_RETRY_MAX_MS = 5 * 60_000;

export function retryDelayMs(attempt: number) {
  return Math.min(CRAWL_JOB_RETRY_MAX_MS, CRAWL_JOB_RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1));
}

/** One database statement claims a single eligible row; SKIP LOCKED coordinates all worker replicas. */
export async function claimCrawlJob(now = new Date()): Promise<ClaimedCrawlJob | null> {
  const leaseToken = crypto.randomUUID();
  const leaseExpiresAt = new Date(now.getTime() + CRAWL_JOB_LEASE_MS);
  const claimed = await prisma.$queryRaw<ClaimedCrawlJob[]>(Prisma.sql`
    WITH candidate AS (
      SELECT "id" FROM "CrawlJob"
      WHERE "attempts" < "maxAttempts"
        AND (("status" = 'QUEUED'::"CrawlStatus" AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now}))
          OR ("status" = 'RUNNING'::"CrawlStatus" AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})))
      ORDER BY "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE "CrawlJob" AS job
    SET "status" = 'RUNNING'::"CrawlStatus",
        "attempts" = job."attempts" + 1,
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
  const job = claimed[0];
  return job?.userId ? job : null;
}

export async function heartbeatCrawlJob(job: ClaimedCrawlJob, now = new Date()) {
  const result = await prisma.crawlJob.updateMany({
    where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken },
    data: { heartbeatAt: now, leaseExpiresAt: new Date(now.getTime() + CRAWL_JOB_LEASE_MS) },
  });
  return result.count === 1;
}

export async function recordCrawlJobFailure(job: ClaimedCrawlJob, error: unknown, now = new Date()) {
  const rawMessage = error instanceof Error ? error.message : "";
  const errorMessage = rawMessage === "No crawlable content found"
    ? rawMessage
    : rawMessage.includes("Embedding provider")
      ? "Embedding provider unavailable; retry scheduled."
      : "Website ingestion failed; retry scheduled.";
  const terminal = job.attempts >= job.maxAttempts;
  const updated = await prisma.crawlJob.updateMany({
    where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken },
    data: {
      status: terminal ? "FAILED" : "QUEUED",
      errorMessage,
      completedAt: terminal ? now : null,
      nextRetryAt: terminal ? null : new Date(now.getTime() + retryDelayMs(job.attempts)),
      leaseToken: null,
      leaseExpiresAt: null,
      heartbeatAt: null,
    },
  });
  if (updated.count && terminal) await prisma.website.updateMany({ where: { id: job.websiteId, userId: job.userId, status: "CRAWLING" }, data: { status: "ERROR" } });
  return updated.count === 1;
}

export async function failExhaustedExpiredJobs(now = new Date()) {
  const expired = await prisma.$queryRaw<Array<{ id: string; websiteId: string; userId: string }>>(Prisma.sql`
    UPDATE "CrawlJob"
    SET "status" = 'FAILED'::"CrawlStatus", "completedAt" = ${now},
        "errorMessage" = 'Worker lease expired after maximum attempts',
        "leaseToken" = NULL, "leaseExpiresAt" = NULL, "heartbeatAt" = NULL, "nextRetryAt" = NULL
    WHERE "status" = 'RUNNING'::"CrawlStatus"
      AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now}) AND "attempts" >= "maxAttempts"
    RETURNING "id", "websiteId", (SELECT "userId" FROM "Website" WHERE "Website"."id" = "CrawlJob"."websiteId") AS "userId"
  `);
  for (const job of expired)
    if (job.userId) await prisma.website.updateMany({ where: { id: job.websiteId, userId: job.userId, status: "CRAWLING" }, data: { status: "ERROR" } });
  return expired.length;
}
