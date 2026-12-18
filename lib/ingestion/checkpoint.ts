import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import type { ClaimedCrawlJob } from "./jobs";
import { LostCrawlLeaseError } from "./jobs";
import type { RobotsRule } from "./robots";

export type CrawlTaskInput = {
  kind: "PAGE" | "SITEMAP" | "FEED" | "CHUNK";
  url: string;
  depth?: number;
  chunkIndex?: number;
  content?: string;
  contentHash?: string;
  title?: string;
  metadata?: Prisma.InputJsonValue;
};

async function lockOwnedJob(tx: Prisma.TransactionClient, job: ClaimedCrawlJob) {
  const owned = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "CrawlJob"
    WHERE "id" = ${job.id} AND "websiteId" = ${job.websiteId}
      AND "status" = 'RUNNING'::"CrawlStatus" AND "leaseToken" = ${job.leaseToken}
      AND "leaseExpiresAt" > clock_timestamp()
    FOR UPDATE
  `);
  if (!owned.length) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
}

async function insertTasks(tx: Prisma.TransactionClient, jobId: string, tasks: CrawlTaskInput[]) {
  if (!tasks.length) return;
  await tx.crawlTask.createMany({
    data: tasks.map((task) => ({
      jobId, kind: task.kind, url: task.url, depth: task.depth ?? 0,
      chunkIndex: task.chunkIndex ?? 0, content: task.content,
      contentHash: task.contentHash, title: task.title, metadata: task.metadata,
    })),
    skipDuplicates: true,
  });
}

export async function seedCrawlJob(job: ClaimedCrawlJob, websiteUrl: string, sitemaps: string[], includeRoot: boolean, robotsRules: RobotsRule[]) {
  await prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const existing = await tx.crawlTask.count({ where: { jobId: job.id } });
    if (existing) return;
    const tasks: CrawlTaskInput[] = [];
    if (includeRoot) tasks.push({ kind: "PAGE", url: websiteUrl, depth: 0 });
    tasks.push(...sitemaps.map((url) => ({ kind: "SITEMAP" as const, url, depth: 0 })));
    await insertTasks(tx, job.id, tasks);
    await tx.crawlJob.update({ where: { id: job.id }, data: { robotsRules: robotsRules as Prisma.InputJsonValue } });
    await tx.website.updateMany({ where: { id: job.websiteId, userId: job.userId }, data: { status: "CRAWLING" } });
  });
}

export async function checkpointRobotsPolicy(job: ClaimedCrawlJob, robotsRules: RobotsRule[]) {
  await prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const updated = await tx.crawlJob.updateMany({
      where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken },
      data: { robotsRules: robotsRules as Prisma.InputJsonValue },
    });
    if (!updated.count) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
  });
}

export async function checkpointChunkEmbedding(job: ClaimedCrawlJob, taskId: string, embedding: number[], embeddingModel: string) {
  await prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const updated = await tx.crawlTask.updateMany({
      where: { id: taskId, jobId: job.id, kind: "CHUNK", status: "PENDING" },
      data: { embedding: embedding as Prisma.InputJsonValue, embeddingModel },
    });
    if (!updated.count) throw new LostCrawlLeaseError("Crawl chunk checkpoint is no longer pending");
  });
}

export async function getNextCrawlTask(job: ClaimedCrawlJob) {
  return prisma.crawlTask.findFirst({
    where: { jobId: job.id, status: "PENDING", job: { is: { status: "RUNNING", leaseToken: job.leaseToken, leaseExpiresAt: { gt: new Date() } } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function checkpointCompletedTask(job: ClaimedCrawlJob, taskId: string, discovered: CrawlTaskInput[] = [], pageCounts?: { crawled: number; found: number }) {
  return prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const changed = await tx.crawlTask.updateMany({ where: { id: taskId, jobId: job.id, status: "PENDING" }, data: { status: "COMPLETED", completedAt: new Date(), errorMessage: null } });
    if (!changed.count) return false;
    await insertTasks(tx, job.id, discovered);
    if (pageCounts) await tx.crawlJob.update({ where: { id: job.id }, data: { pagesCrawled: { increment: pageCounts.crawled }, pagesFound: { increment: pageCounts.found } } });
    return true;
  });
}

export async function checkpointSkippedTask(job: ClaimedCrawlJob, taskId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const changed = await tx.crawlTask.updateMany({ where: { id: taskId, jobId: job.id, status: "PENDING" }, data: { status: "SKIPPED", errorMessage: reason.slice(0, 240), completedAt: new Date() } });
    return changed.count === 1;
  });
}

export async function checkpointChunkDocument(job: ClaimedCrawlJob, taskId: string, documentId: string | null, input?: { sourceUrl: string; title: string | null; content: string; contentHash: string; chunkIndex: number; embedding: string; metadata: Prisma.InputJsonValue | null }) {
  await prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    if (input && documentId) {
      const inserted = await tx.$executeRaw(Prisma.sql`
        INSERT INTO "Document" ("id", "websiteId", "sourceUrl", "title", "content", "contentHash", "chunkIndex", "embedding", "metadata", "createdAt", "updatedAt")
        SELECT ${documentId}, ${job.websiteId}, ${input.sourceUrl}, ${input.title}, ${input.content}, ${input.contentHash}, ${input.chunkIndex}, ${input.embedding}::vector, ${input.metadata === null ? null : JSON.stringify(input.metadata)}::jsonb, NOW(), NOW()
        WHERE EXISTS (SELECT 1 FROM "CrawlJob" WHERE "id" = ${job.id} AND "websiteId" = ${job.websiteId} AND "status" = 'RUNNING'::"CrawlStatus" AND "leaseToken" = ${job.leaseToken} AND "leaseExpiresAt" > clock_timestamp())
        ON CONFLICT ("websiteId", "contentHash", "chunkIndex") DO NOTHING
      `);
      if (inserted !== 1) throw new LostCrawlLeaseError("Crawl job lease was lost before document persistence");
    }
    const completed = await tx.$executeRaw(Prisma.sql`
      UPDATE "CrawlTask" AS task
      SET "status" = 'COMPLETED'::"CrawlTaskStatus", "completedAt" = clock_timestamp(),
          "errorMessage" = NULL, "content" = NULL, "metadata" = NULL,
          "embedding" = NULL, "embeddingModel" = NULL, "title" = NULL
      WHERE task."id" = ${taskId} AND task."jobId" = ${job.id}
        AND task."kind" = 'CHUNK'::"CrawlTaskKind" AND task."status" = 'PENDING'::"CrawlTaskStatus"
        AND EXISTS (
          SELECT 1 FROM "CrawlJob" AS job
          WHERE job."id" = ${job.id} AND job."websiteId" = ${job.websiteId}
            AND job."status" = 'RUNNING'::"CrawlStatus" AND job."leaseToken" = ${job.leaseToken}
            AND job."leaseExpiresAt" > clock_timestamp()
        )
    `);
    if (completed !== 1) throw new LostCrawlLeaseError("Crawl job lease was lost before completing the chunk checkpoint");
  });
}

export async function skipRemainingDiscoveryTasks(job: ClaimedCrawlJob) {
  await prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    await tx.crawlTask.updateMany({ where: { jobId: job.id, kind: { in: ["PAGE", "SITEMAP", "FEED"] }, status: "PENDING" }, data: { status: "SKIPPED", errorMessage: "Maximum page count reached", completedAt: new Date() } });
  });
}

export async function releaseCrawlJobForContinuation(job: ClaimedCrawlJob, now = new Date()) {
  const result = await prisma.crawlJob.updateMany({
    where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken, leaseExpiresAt: { gt: now } },
    data: { status: "QUEUED", leaseToken: null, leaseExpiresAt: null, heartbeatAt: null, nextRetryAt: null },
  });
  return result.count === 1;
}

export async function finalizeDrainedCrawlJob(job: ClaimedCrawlJob, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    await lockOwnedJob(tx, job);
    const remaining = await tx.crawlTask.count({ where: { jobId: job.id, status: "PENDING" } });
    if (remaining) return "CONTINUATION" as const;
    const current = await tx.crawlJob.findUnique({ where: { id: job.id }, select: { pagesFound: true } });
    const empty = !current?.pagesFound;
    const result = await tx.crawlJob.updateMany({
      where: { id: job.id, websiteId: job.websiteId, status: "RUNNING", leaseToken: job.leaseToken, leaseExpiresAt: { gt: now } },
      data: { status: empty ? "FAILED" : "COMPLETED", errorMessage: empty ? "No crawlable content found" : null, completedAt: now, nextRetryAt: null, leaseToken: null, leaseExpiresAt: null, heartbeatAt: null },
    });
    if (!result.count) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
    await tx.website.updateMany({ where: { id: job.websiteId, userId: job.userId }, data: { status: empty ? "ERROR" : "ACTIVE", ...(empty ? {} : { lastCrawledAt: now }) } });
    return empty ? "FAILED" as const : "COMPLETED" as const;
  });
}
