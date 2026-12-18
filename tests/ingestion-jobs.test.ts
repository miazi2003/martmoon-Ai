import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryRaw, updateMany, websiteUpdateMany } = vi.hoisted(() => ({
  queryRaw: vi.fn(), updateMany: vi.fn(), websiteUpdateMany: vi.fn(),
}));
vi.mock("../lib/db", () => ({ prisma: { $queryRaw: queryRaw, crawlJob: { updateMany }, website: { updateMany: websiteUpdateMany } } }));

import { claimCrawlJob, failExhaustedExpiredJobs, heartbeatCrawlJob, recordCrawlJobFailure, retryDelayMs } from "../lib/ingestion/jobs";

describe("durable ingestion job coordination", () => {
  beforeEach(() => { queryRaw.mockReset(); updateMany.mockReset(); websiteUpdateMany.mockReset(); });

  it("atomically claims one job and prevents a duplicate claimant", async () => {
    const job = { id: "job-1", websiteId: "site-1", userId: "user-1", leaseToken: "lease-1", attempts: 1, maxAttempts: 5 };
    queryRaw.mockResolvedValueOnce([job]).mockResolvedValueOnce([]);
    await expect(claimCrawlJob(new Date("2026-12-17T00:00:00Z"))).resolves.toEqual(job);
    await expect(claimCrawlJob(new Date("2026-12-17T00:00:00Z"))).resolves.toBeNull();
    expect(queryRaw).toHaveBeenCalledTimes(2);
    const sql = String(queryRaw.mock.calls[0][0].sql);
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("leaseExpiresAt");
    expect(sql).toContain('"leaseExpiresAt" IS NULL');
    expect(sql).toContain("attempts");
  });

  it("renews only the matching active lease", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    await expect(heartbeatCrawlJob({ id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 1, maxAttempts: 5 })).resolves.toBe(true);
    expect(updateMany.mock.calls[0][0].where.leaseToken).toBe("t");
  });

  it("requeues failures with bounded exponential backoff and then fails terminally", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const job = { id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 2, maxAttempts: 5 };
    const now = new Date("2026-12-17T00:00:00Z");
    await recordCrawlJobFailure(job, new Error("temporary"), now);
    expect(updateMany.mock.calls[0][0].data).toMatchObject({ status: "QUEUED", errorMessage: "Website ingestion failed; retry scheduled.", nextRetryAt: new Date(now.getTime() + 10_000), leaseToken: null });
    await recordCrawlJobFailure({ ...job, attempts: 5 }, new Error("last attempt"), now);
    expect(updateMany.mock.calls[1][0].data).toMatchObject({ status: "FAILED", completedAt: now, nextRetryAt: null });
    expect(websiteUpdateMany).toHaveBeenCalledOnce();
    expect(retryDelayMs(100)).toBe(5 * 60_000);
  });

  it("recovers expired running leases and terminalizes exhausted jobs", async () => {
    queryRaw.mockResolvedValue([{ id: "j", websiteId: "s", userId: "u" }]);
    await expect(failExhaustedExpiredJobs()).resolves.toBe(1);
    expect(String(queryRaw.mock.calls[0][0].sql)).toContain('"attempts" >= "maxAttempts"');
    expect(websiteUpdateMany).toHaveBeenCalledWith({ where: { id: "s", userId: "u", status: "CRAWLING" }, data: { status: "ERROR" } });
  });
});
