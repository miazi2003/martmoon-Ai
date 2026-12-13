import { beforeEach, describe, expect, it, vi } from "vitest";

const websiteFindFirst = vi.fn();
const websiteUpdate = vi.fn();
const crawlJobUpdate = vi.fn();
const documentFindFirst = vi.fn();
const executeRaw = vi.fn();

vi.mock("../lib/db", () => ({
  prisma: {
    website: { findFirst: websiteFindFirst, update: websiteUpdate },
    crawlJob: { update: crawlJobUpdate },
    document: { findFirst: documentFindFirst },
    $executeRaw: executeRaw,
  },
}));

const crawlWebsite = vi.fn();
vi.mock("../lib/ingestion/crawler", () => ({ crawlWebsite }));

vi.mock("../lib/ai/embeddings/freellmapi", () => ({
  FreeLLMAPIEmbeddingProvider: class {
    embed = vi.fn();
  },
}));

vi.mock("../generated/prisma/client", () => ({
  Prisma: { sql: () => ({}) },
}));

const { ingestWebsite } = await import("../lib/ingestion/ingest");

describe("website ingestion status", () => {
  beforeEach(() => {
    websiteFindFirst.mockReset();
    websiteUpdate.mockReset();
    crawlJobUpdate.mockReset();
    documentFindFirst.mockReset();
    executeRaw.mockReset();
    crawlWebsite.mockReset();
    websiteFindFirst.mockResolvedValue({
      id: "site-1",
      userId: "user-1",
      url: "https://example.com/",
    });
    websiteUpdate.mockResolvedValue(null);
    crawlJobUpdate.mockResolvedValue(null);
  });

  it("fails and persists an error when zero pages are extracted", async () => {
    crawlWebsite.mockResolvedValue([]);

    await expect(ingestWebsite("site-1", "user-1", "job-1")).rejects.toThrow(
      "Website ingestion failed",
    );

    expect(crawlJobUpdate).toHaveBeenCalledWith({
      where: { id: "job-1" },
      data: expect.objectContaining({
        status: "FAILED",
        errorMessage: "No crawlable content found",
      }),
    });
    expect(websiteUpdate).toHaveBeenLastCalledWith({
      where: { id: "site-1" },
      data: { status: "ERROR" },
    });
  });

  it("completes successfully when pages are extracted", async () => {
    crawlWebsite.mockResolvedValue([
      {
        url: "https://example.com/",
        title: "Example",
        text: "Useful content",
        metadata: {},
      },
    ]);
    documentFindFirst.mockResolvedValue({ id: "existing-document" });

    await expect(
      ingestWebsite("site-1", "user-1", "job-1"),
    ).resolves.toEqual({ documents: 0, pages: 1 });

    expect(crawlJobUpdate).toHaveBeenCalledWith({
      where: { id: "job-1" },
      data: expect.objectContaining({
        status: "COMPLETED",
        pagesFound: 1,
        pagesCrawled: 1,
      }),
    });
    expect(websiteUpdate).toHaveBeenLastCalledWith({
      where: { id: "site-1" },
      data: expect.objectContaining({ status: "ACTIVE" }),
    });
  });
});
