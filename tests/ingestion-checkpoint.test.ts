import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  task: {
    status: "PENDING",
    content: "durable chunk text",
    metadata: { source: "page" },
    embedding: Array(3072).fill(0.25),
    embeddingModel: "test-model",
    title: "Chunk title",
  },
  documents: 0,
  affectedRows: [] as number[],
  tx: undefined as unknown,
}));

const prismaMock = vi.hoisted(() => ({ $transaction: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: prismaMock }));

import { checkpointChunkDocument } from "../lib/ingestion/checkpoint";
import { LostCrawlLeaseError, type ClaimedCrawlJob } from "../lib/ingestion/jobs";

const job: ClaimedCrawlJob = {
  id: "job-1",
  websiteId: "site-1",
  userId: "tenant-1",
  leaseToken: "lease-1",
  attempts: 0,
  maxAttempts: 5,
};

describe("atomic chunk document checkpoint", () => {
  it("preserves pending chunk data when the lease expires before the guarded insert", async () => {
    fixture.task.status = "PENDING";
    fixture.task.content = "durable chunk text";
    fixture.task.embedding = Array(3072).fill(0.25);
    fixture.task.embeddingModel = "test-model";
    fixture.documents = 0;
    fixture.affectedRows = [0];

    const executeRaw = vi.fn(async () => fixture.affectedRows.shift() ?? 0);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: job.id }]),
      $executeRaw: executeRaw,
      crawlTask: { updateMany: vi.fn() },
    };
    prismaMock.$transaction.mockImplementation(async (callback: (transaction: unknown) => Promise<unknown>) => {
      const taskBefore = structuredClone(fixture.task);
      const documentsBefore = fixture.documents;
      try {
        return await callback(tx);
      } catch (error) {
        Object.assign(fixture.task, taskBefore);
        fixture.documents = documentsBefore;
        throw error;
      }
    });

    await expect(checkpointChunkDocument(job, "task-1", "document-1", {
      sourceUrl: "https://example.test/page",
      title: "Chunk title",
      content: "durable chunk text",
      contentHash: "hash-1",
      chunkIndex: 0,
      embedding: `[${Array(3072).fill(0.25).join(",")}]`,
      metadata: { source: "page" },
    })).rejects.toBeInstanceOf(LostCrawlLeaseError);

    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(executeRaw).toHaveBeenCalledOnce();
    expect(tx.crawlTask.updateMany).not.toHaveBeenCalled();
    expect(fixture.task).toMatchObject({
      status: "PENDING",
      content: "durable chunk text",
      embeddingModel: "test-model",
    });
    expect(fixture.task.embedding).toHaveLength(3072);
    expect(fixture.documents).toBe(0);
  });

  it("rolls back inserted document data if the lease expires before task completion", async () => {
    fixture.task.status = "PENDING";
    fixture.task.content = "durable chunk text";
    fixture.task.embedding = Array(3072).fill(0.25);
    fixture.task.embeddingModel = "test-model";
    fixture.documents = 0;
    fixture.affectedRows = [1, 0];

    const executeRaw = vi.fn(async () => {
      const rows = fixture.affectedRows.shift() ?? 0;
      if (rows && fixture.documents === 0) fixture.documents = 1;
      return rows;
    });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: job.id }]),
      $executeRaw: executeRaw,
      crawlTask: { updateMany: vi.fn() },
    };
    prismaMock.$transaction.mockImplementation(async (callback: (transaction: unknown) => Promise<unknown>) => {
      const taskBefore = structuredClone(fixture.task);
      const documentsBefore = fixture.documents;
      try {
        return await callback(tx);
      } catch (error) {
        Object.assign(fixture.task, taskBefore);
        fixture.documents = documentsBefore;
        throw error;
      }
    });

    await expect(checkpointChunkDocument(job, "task-1", "document-1", {
      sourceUrl: "https://example.test/page",
      title: "Chunk title",
      content: "durable chunk text",
      contentHash: "hash-1",
      chunkIndex: 0,
      embedding: `[${Array(3072).fill(0.25).join(",")}]`,
      metadata: { source: "page" },
    })).rejects.toBeInstanceOf(LostCrawlLeaseError);

    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(fixture.documents).toBe(0);
    expect(fixture.task).toMatchObject({ status: "PENDING", content: "durable chunk text", embeddingModel: "test-model" });
  });
});
