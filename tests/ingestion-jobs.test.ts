import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviderError } from "../lib/ai/errors";

const { queryRaw, updateMany, websiteUpdateMany } = vi.hoisted(() => ({ queryRaw: vi.fn(), updateMany: vi.fn(), websiteUpdateMany: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { $queryRaw: queryRaw, crawlJob: { updateMany }, website: { updateMany: websiteUpdateMany } } }));

import { claimCrawlJob, heartbeatCrawlJob, recordCrawlJobFailure, recoverExpiredCrawlJobs, retryDelayMs, PermanentIngestionError } from "../lib/ingestion/jobs";

describe("durable ingestion job coordination", () => {
  beforeEach(() => { queryRaw.mockReset(); updateMany.mockReset(); websiteUpdateMany.mockReset(); });

  it("atomically claims one eligible queued job and prevents a duplicate claimant", async () => {
    const job = { id: "job-1", websiteId: "site-1", userId: "user-1", leaseToken: "lease-1", attempts: 0, maxAttempts: 5 };
    queryRaw.mockResolvedValueOnce([job]).mockResolvedValueOnce([]);
    await expect(claimCrawlJob(new Date("2026-12-17T00:00:00Z"))).resolves.toEqual(job);
    await expect(claimCrawlJob(new Date("2026-12-17T00:00:00Z"))).resolves.toBeNull();
    const sql = String(queryRaw.mock.calls[0][0].sql);
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("'QUEUED'::\"CrawlStatus\"");
    expect(sql).toContain("nextRetryAt");
    expect(sql).not.toContain('"attempts" = job."attempts" + 1');
  });

  it("renews only the matching unexpired lease", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    await expect(heartbeatCrawlJob({ id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 1, maxAttempts: 5 })).resolves.toBe(true);
    expect(updateMany.mock.calls[0][0].where).toMatchObject({ leaseToken: "t", leaseExpiresAt: { gt: expect.any(Date) } });
  });

  it("uses bounded backoff for transient failures and respects maxAttempts", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const job = { id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 2, maxAttempts: 5 };
    const now = new Date("2026-12-17T00:00:00Z");
    await recordCrawlJobFailure(job, new Error("temporary"), now, 0.5);
    expect(updateMany.mock.calls[0][0].data).toMatchObject({ status: "QUEUED", attempts: 3, nextRetryAt: new Date(now.getTime() + retryDelayMs(3, 0.5)), leaseToken: null });
    await recordCrawlJobFailure({ ...job, attempts: 4 }, new Error("last attempt"), now);
    expect(updateMany.mock.calls[1][0].data).toMatchObject({ status: "FAILED", attempts: 5, completedAt: now, nextRetryAt: null });
    expect(websiteUpdateMany).toHaveBeenCalledOnce();
    expect(retryDelayMs(100)).toBeLessThanOrEqual(5 * 60_000);
    expect(retryDelayMs(100)).toBeGreaterThanOrEqual(5 * 60_000 * 0.75);
  });

  it("honors Gemini retry hints and never immediately requeues a rate-limited job", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const error = new AIProviderError("AI provider request failed with status 429", "gemini", 429);
    error.retryAfterMs = 120_000;
    const now = new Date("2026-12-17T00:00:00Z");

    await recordCrawlJobFailure(
      { id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 2, maxAttempts: 5 },
      error,
      now,
      0,
    );

    expect(updateMany.mock.calls[0][0].data).toMatchObject({
      status: "QUEUED",
      nextRetryAt: new Date(now.getTime() + 120_000),
      errorMessage: "Embedding provider unavailable; retry scheduled.",
    });
  });

  it("marks permanent failures terminal without retrying", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    await recordCrawlJobFailure({ id: "j", websiteId: "s", userId: "u", leaseToken: "t", attempts: 0, maxAttempts: 5 }, new PermanentIngestionError("invalid"));
    expect(updateMany.mock.calls[0][0].data).toMatchObject({ status: "FAILED", attempts: 1, nextRetryAt: null });
  });

  it("backs off expired leases and terminalizes only exhausted jobs", async () => {
    queryRaw.mockResolvedValue([
      { id: "retry", websiteId: "s1", userId: "u1", status: "QUEUED" },
      { id: "terminal", websiteId: "s2", userId: "u2", status: "FAILED" },
    ]);
    await expect(recoverExpiredCrawlJobs(new Date("2026-12-17T00:00:00Z"), 10)).resolves.toBe(2);
    const sql = String(queryRaw.mock.calls[0][0].sql);
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("POWER");
    expect(sql).toContain("maxAttempts");
    expect(sql.match(/::timestamp\(3\)/g)).toHaveLength(3);
    expect(websiteUpdateMany).toHaveBeenCalledOnce();
    expect(websiteUpdateMany).toHaveBeenCalledWith({ where: { id: "s2", userId: "u2", status: "CRAWLING" }, data: { status: "ERROR" } });
  });
});
