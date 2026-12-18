import { beforeEach, describe, expect, it, vi } from "vitest";

const { websiteFindFirst, websiteUpdateMany, jobFindFirst, jobUpdateMany, documentFindFirst, executeRaw } = vi.hoisted(() => ({ websiteFindFirst: vi.fn(), websiteUpdateMany: vi.fn(), jobFindFirst: vi.fn(), jobUpdateMany: vi.fn(), documentFindFirst: vi.fn(), executeRaw: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { website: { findFirst: websiteFindFirst, updateMany: websiteUpdateMany }, crawlJob: { findFirst: jobFindFirst, updateMany: jobUpdateMany }, document: { findFirst: documentFindFirst }, $executeRaw: executeRaw } }));
const crawlWebsite = vi.fn();
vi.mock("../lib/ingestion/crawler", () => ({ crawlWebsite }));
vi.mock("../lib/ai/embeddings/freellmapi", () => ({ FreeLLMAPIEmbeddingProvider: class { embed = vi.fn(); } }));
vi.mock("../generated/prisma/client", () => ({ Prisma: { sql: () => ({}) } }));
const { ingestWebsite } = await import("../lib/ingestion/ingest");

describe("leased website ingestion", () => {
  beforeEach(() => {
    websiteFindFirst.mockReset(); websiteUpdateMany.mockReset(); jobFindFirst.mockReset(); jobUpdateMany.mockReset(); documentFindFirst.mockReset(); executeRaw.mockReset(); crawlWebsite.mockReset();
    websiteFindFirst.mockResolvedValue({ id: "site-1", userId: "user-1", url: "https://example.com/" });
    websiteUpdateMany.mockResolvedValue({ count: 1 }); jobFindFirst.mockResolvedValue({ id: "job-1" }); jobUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("marks owned work completed and only updates documents in the requested tenant site", async () => {
    crawlWebsite.mockResolvedValue([{ url: "https://example.com/", title: "Example", text: "Useful content", metadata: {} }]);
    documentFindFirst.mockResolvedValue({ id: "existing-document" });
    await expect(ingestWebsite("site-1", "user-1", "job-1", "lease-1")).resolves.toEqual({ documents: 0, pages: 1 });
    expect(jobFindFirst).toHaveBeenCalledWith({ where: { id: "job-1", websiteId: "site-1", status: "RUNNING", leaseToken: "lease-1" } });
    expect(jobUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ leaseToken: "lease-1" }), data: expect.objectContaining({ status: "COMPLETED", pagesFound: 1 }) }));
    expect(websiteFindFirst).toHaveBeenCalledWith({ where: { id: "site-1", userId: "user-1" } });
  });

  it("does not process when the worker no longer owns the job lease", async () => {
    jobFindFirst.mockResolvedValue(null);
    await expect(ingestWebsite("site-1", "user-1", "job-1", "stale-lease")).resolves.toEqual({ documents: 0, pages: 0 });
    expect(crawlWebsite).not.toHaveBeenCalled();
  });

  it("throws failed ingestion to the worker for retry policy", async () => {
    crawlWebsite.mockResolvedValue([]);
    await expect(ingestWebsite("site-1", "user-1", "job-1", "lease-1")).rejects.toThrow("No crawlable content found");
    expect(jobUpdateMany).not.toHaveBeenCalled();
    expect(websiteUpdateMany).toHaveBeenCalledWith({ where: { id: "site-1", userId: "user-1", crawlJobs: { some: { id: "job-1", status: "RUNNING", leaseToken: "lease-1" } } }, data: { status: "CRAWLING" } });
  });
});
