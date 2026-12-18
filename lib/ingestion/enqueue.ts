import { prisma } from "../db";

const ACTIVE_STATUSES = ["QUEUED", "RUNNING"] as const;

export class ActiveCrawlJobConflictError extends Error {
  constructor() {
    super("An ingestion job is already active for this website");
    this.name = "ActiveCrawlJobConflictError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "code" in error && (error.code === "P2002" || error.code === "23505");
}

/** The partial unique index is authoritative; this read only returns the winning job after a race. */
export async function enqueueCrawlJob(websiteId: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const job = await prisma.crawlJob.create({ data: { websiteId, status: "QUEUED" } });
      return { job, alreadyActive: false };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const active = await prisma.crawlJob.findFirst({
        where: { websiteId, status: { in: [...ACTIVE_STATUSES] } },
        orderBy: { createdAt: "asc" },
      });
      if (active) return { job: active, alreadyActive: true };
      // The conflicting job may have completed between the unique violation and lookup.
      if (attempt === 1) throw new ActiveCrawlJobConflictError();
    }
  }
  throw new ActiveCrawlJobConflictError();
}
