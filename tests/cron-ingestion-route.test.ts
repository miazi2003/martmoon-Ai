import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { processWorkerBatch, getDatabaseDiagnostics } = vi.hoisted(() => ({ processWorkerBatch: vi.fn(), getDatabaseDiagnostics: vi.fn() }));
vi.mock("../lib/ingestion/worker", () => ({ processWorkerBatch }));
vi.mock("../lib/db-diagnostics", () => ({ getDatabaseDiagnostics }));

import { maxDuration, POST } from "../app/api/cron/ingestion/route";

const testSecret = `cron-test-${"x".repeat(40)}`;
const originalEnvironment = {
  CRON_SECRET: process.env.CRON_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
};
const batchResult = {
  claimed: 1,
  completed: 0,
  continued: 1,
  retried: 0,
  failed: 0,
  lostLease: 0,
  recovered: 0,
  workUnits: 1,
  durationMs: 1_234,
};

function request(authorization?: string) {
  return new Request("https://app.example.test/api/cron/ingestion", {
    method: "POST",
    headers: authorization ? { authorization } : undefined,
  });
}

describe("secured ingestion Cron route", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = testSecret;
    process.env.DATABASE_URL = "postgresql://placeholder.invalid/app";
    process.env.GOOGLE_API_KEY = "test-google-key";
    processWorkerBatch.mockReset().mockImplementation(async (options) => {
      options.onJobClaimed?.("test-claimed-job");
      return batchResult;
    });
    getDatabaseDiagnostics.mockReset().mockResolvedValue({ databaseFingerprint: "0123456789abcdef", eligibleQueuedCount: 1 });
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("returns 401 when the Authorization header is missing", async () => {
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(processWorkerBatch).not.toHaveBeenCalled();
  });

  it("returns 401 for an invalid bearer secret", async () => {
    const response = await POST(request("Bearer invalid-secret"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(processWorkerBatch).not.toHaveBeenCalled();
  });

  it("returns 401 when CRON_SECRET is missing from the server environment", async () => {
    delete process.env.CRON_SECRET;
    const response = await POST(request(`Bearer ${testSecret}`));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(processWorkerBatch).not.toHaveBeenCalled();
  });

  it("runs one bounded batch and returns lifecycle counts", async () => {
    const response = await POST(request(`Bearer ${testSecret}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ...batchResult });
    expect(processWorkerBatch).toHaveBeenCalledWith(expect.objectContaining({
      maxJobs: 1,
      maxDurationMs: 58_000,
      maxWorkUnitsPerJob: 1,
      deadlineSafetyMs: 8_000,
      minJobBudgetMs: 1_000,
      onJobClaimed: expect.any(Function),
    }));
  });

  it("logs eligible-but-unclaimed batches with a database fingerprint", async () => {
    const zeroClaimResult = { ...batchResult, claimed: 0, continued: 0 };
    processWorkerBatch.mockResolvedValueOnce(zeroClaimResult);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      const response = await POST(request(`Bearer ${testSecret}`));
      expect(response.status).toBe(200);
      const completed = info.mock.calls
        .map(([message]) => typeof message === "string" ? JSON.parse(message) as Record<string, unknown> : {})
        .find((entry) => entry.event === "ingestion_cron_completed");
      expect(completed).toMatchObject({
        databaseFingerprint: "0123456789abcdef",
        eligibleQueuedCount: 1,
        claimedJobIds: [],
        eligibleButUnclaimed: true,
        workerResult: zeroClaimResult,
      });
    } finally {
      info.mockRestore();
    }
  });

  it("does not expose processor exception messages", async () => {
    processWorkerBatch.mockRejectedValueOnce(new Error(`private failure ${testSecret}`));
    const response = await POST(request(`Bearer ${testSecret}`));
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toBe(JSON.stringify({ error: "Ingestion batch failed" }));
    expect(body).not.toContain(testSecret);
  });

  it("keeps concurrent invocations on the shared bounded worker path", async () => {
    const [first, second] = await Promise.all([
      POST(request(`Bearer ${testSecret}`)),
      POST(request(`Bearer ${testSecret}`)),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(processWorkerBatch).toHaveBeenCalledTimes(2);
    expect(processWorkerBatch.mock.calls.every(([options]) => options.maxJobs === 1)).toBe(true);
  });

  it("declares a 60 second serverless function ceiling", () => {
    expect(maxDuration).toBe(60);
  });
});
