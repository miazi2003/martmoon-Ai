import { afterEach, describe, expect, it, vi } from "vitest";

const { transaction, executeRaw } = vi.hoisted(() => ({ transaction: vi.fn(), executeRaw: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { $transaction: transaction } }));

import { withEmbeddingQuota } from "../lib/ai/embeddings/quota";

describe("global Gemini embedding quota gate", () => {
  afterEach(() => {
    transaction.mockReset();
    executeRaw.mockReset();
  });

  it("holds a transaction-scoped global advisory lock and paces by estimated input tokens", async () => {
    executeRaw.mockResolvedValue(1);
    transaction.mockImplementation(async (callback: (tx: { $executeRaw: typeof executeRaw }) => Promise<unknown>, options: unknown) => {
      expect(options).toEqual({ maxWait: 30_000, timeout: 60_000 });
      return callback({ $executeRaw: executeRaw });
    });
    const request = vi.fn().mockResolvedValue("response");

    await expect(withEmbeddingQuota("123456", undefined, request)).resolves.toBe("response");

    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(String(executeRaw.mock.calls[0][0].sql)).toContain("pg_advisory_xact_lock");
    expect(String(executeRaw.mock.calls[1][0].sql)).toContain("pg_sleep");
    expect(executeRaw.mock.calls[1][0].values[0]).toBeCloseTo(0.005);
  });

  it("paces and releases the global gate after a failed provider attempt", async () => {
    executeRaw.mockResolvedValue(1);
    transaction.mockImplementation(async (callback: (tx: { $executeRaw: typeof executeRaw }) => Promise<unknown>) => callback({ $executeRaw: executeRaw }));
    const request = vi.fn().mockRejectedValue(new Error("temporary provider error"));

    await expect(withEmbeddingQuota("123", undefined, request)).rejects.toThrow("temporary provider error");
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });
});
