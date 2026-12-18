import { describe, expect, it, vi } from "vitest";
import type { ClaimedCrawlJob } from "../lib/ingestion/jobs";
import { PermanentIngestionError } from "../lib/ingestion/jobs";
import { BrowserRenderError } from "../lib/ingestion/rendering/playwright-renderer";
import { pollFailureDelayMs, processClaimedJob, processWorkerBatch, runWorker, workerBatchConfigFromEnv, type WorkerDependencies } from "../lib/ingestion/worker";

const job: ClaimedCrawlJob = { id: "job", websiteId: "site", userId: "tenant", leaseToken: "lease", attempts: 1, maxAttempts: 5 };
function dependencies(overrides: Partial<WorkerDependencies> = {}): WorkerDependencies {
  return {
    claim: vi.fn().mockResolvedValue(null), heartbeat: vi.fn().mockResolvedValue(true), recoverExpired: vi.fn().mockResolvedValue(0),
    fail: vi.fn().mockResolvedValue(true), process: vi.fn().mockResolvedValue({ state: "COMPLETED", workUnits: 1 }),
    release: vi.fn().mockResolvedValue(true), sleep: vi.fn().mockResolvedValue(undefined), now: () => 0,
    ...overrides,
  };
}

describe("bounded ingestion worker", () => {
  it("defaults to a batch budget that permits one bounded network or embedding unit", () => {
    const original = process.env.INGESTION_WORKER_MAX_DURATION_MS;
    delete process.env.INGESTION_WORKER_MAX_DURATION_MS;
    try {
      expect(workerBatchConfigFromEnv().maxDurationMs).toBe(60_000);
      process.env.INGESTION_WORKER_MAX_DURATION_MS = "50000";
      expect(workerBatchConfigFromEnv().maxDurationMs).toBe(60_000);
    } finally {
      if (original === undefined) delete process.env.INGESTION_WORKER_MAX_DURATION_MS;
      else process.env.INGESTION_WORKER_MAX_DURATION_MS = original;
    }
  });

  it("processes no more than maxJobs and reports structured results", async () => {
    const claim = vi.fn().mockResolvedValue(job);
    const deps = dependencies({ claim });
    const result = await processWorkerBatch({ maxJobs: 2, maxDurationMs: 120_000, minJobBudgetMs: 1, deadlineSafetyMs: 0 }, deps);
    expect(result).toMatchObject({ claimed: 2, completed: 2, continued: 0, workUnits: 2, durationMs: 0 });
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it("reports each claimed job id to the caller exactly once", async () => {
    const onJobClaimed = vi.fn();
    const claim = vi.fn().mockResolvedValueOnce(job);
    await processWorkerBatch({ maxJobs: 1, maxDurationMs: 120_000, minJobBudgetMs: 1, onJobClaimed }, dependencies({ claim }));
    expect(onJobClaimed).toHaveBeenCalledTimes(1);
    expect(onJobClaimed).toHaveBeenCalledWith(job.id);
  });

  it("does not claim a job when the execution deadline is too close", async () => {
    const claim = vi.fn();
    const result = await processWorkerBatch({ maxJobs: 3, maxDurationMs: 100, minJobBudgetMs: 59_999, deadlineSafetyMs: 1 }, dependencies({ claim }));
    expect(claim).not.toHaveBeenCalled();
    expect(result.claimed).toBe(0);
  });

  it("normalizes a direct 50 second override to the supported 60 second batch budget", async () => {
    const claim = vi.fn().mockResolvedValueOnce(job);
    const process = vi.fn(async (_job, budget) => {
      expect(budget.shouldContinue(45_000)).toBe(true);
      return { state: "CONTINUATION" as const, workUnits: 0 };
    });
    const deps = dependencies({ claim, process });
    await processWorkerBatch({ maxJobs: 1, maxDurationMs: 50_000, minJobBudgetMs: 1 }, deps);
    expect(claim).toHaveBeenCalledOnce();
    expect(process).toHaveBeenCalledOnce();
  });

  it("uses the shutdown margin as part of the work-unit admission check", async () => {
    let clock = 0;
    const process = vi.fn(async (_job, budget) => {
      clock = 10_000;
      expect(budget.shouldContinue(45_001)).toBe(false);
      expect(budget.shouldContinue(44_999)).toBe(true);
      return { state: "CONTINUATION" as const, workUnits: 0 };
    });
    const deps = dependencies({ claim: vi.fn().mockResolvedValueOnce(job), process, now: () => clock });
    await processWorkerBatch({ maxJobs: 1, maxDurationMs: 60_000, minJobBudgetMs: 1 }, deps);
  });

  it("releases a continuing batch without recording a failure attempt", async () => {
    const deps = dependencies({ claim: vi.fn().mockResolvedValueOnce(job), process: vi.fn().mockResolvedValue({ state: "CONTINUATION", workUnits: 2 }) });
    const result = await processWorkerBatch({ maxJobs: 1, maxDurationMs: 90_000, minJobBudgetMs: 1, deadlineSafetyMs: 0 }, deps);
    expect(result.continued).toBe(1);
    expect(deps.release).toHaveBeenCalledWith(job);
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it("records transient failures for retry and permanent failures terminally", async () => {
    const transient = dependencies({ claim: vi.fn().mockResolvedValueOnce(job), process: vi.fn().mockRejectedValueOnce(new Error("network timeout")) });
    const transientResult = await processWorkerBatch({ maxJobs: 1, maxDurationMs: 90_000, minJobBudgetMs: 1, deadlineSafetyMs: 0 }, transient);
    expect(transientResult.retried).toBe(1);
    expect(transient.fail).toHaveBeenCalledWith(job, expect.any(Error));

    const permanentJob = { ...job, attempts: 0 };
    const permanent = dependencies({ claim: vi.fn().mockResolvedValueOnce(permanentJob), process: vi.fn().mockRejectedValueOnce(new PermanentIngestionError("invalid configuration")) });
    const permanentResult = await processWorkerBatch({ maxJobs: 1, maxDurationMs: 90_000, minJobBudgetMs: 1, deadlineSafetyMs: 0 }, permanent);
    expect(permanentResult.failed).toBe(1);
  });

  it("records browser rendering failures for the durable retry path", async () => {
    const deps = dependencies({
      claim: vi.fn().mockResolvedValueOnce(job),
      process: vi.fn().mockRejectedValueOnce(new BrowserRenderError("Browser navigation failed")),
    });
    const result = await processWorkerBatch({ maxJobs: 1, maxDurationMs: 90_000, minJobBudgetMs: 1, deadlineSafetyMs: 0 }, deps);
    expect(result.retried).toBe(1);
    expect(result.failed).toBe(0);
    expect(deps.fail).toHaveBeenCalledWith(job, expect.objectContaining({ name: "BrowserRenderError" }));
  });

  it("stops claiming after graceful shutdown but finishes the active job", async () => {
    const controller = new AbortController();
    const claim = vi.fn().mockResolvedValueOnce(job);
    const process = vi.fn(async () => { controller.abort(); return { state: "COMPLETED" as const, workUnits: 1 }; });
    const deps = dependencies({ claim, process });
    await runWorker(controller.signal, deps);
    expect(claim).toHaveBeenCalledOnce();
    expect(process).toHaveBeenCalledOnce();
  });

  it("backs off with jitter after poll failures and caps the delay", async () => {
    expect(pollFailureDelayMs(0, 0)).toBe(3_750);
    expect(pollFailureDelayMs(0, 1)).toBe(6_250);
    expect(pollFailureDelayMs(20, 1)).toBe(60_000);
  });

  it("waits before polling again after a transient database failure", async () => {
    const controller = new AbortController();
    const recoverExpired = vi.fn().mockRejectedValueOnce(Object.assign(new Error("database unavailable"), { code: "P1001" }));
    const sleep = vi.fn(async (_ms: number, signal: AbortSignal) => { controller.abort(); expect(signal.aborted).toBe(true); });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await runWorker(controller.signal, dependencies({ recoverExpired, sleep }));
      expect(sleep).toHaveBeenCalledOnce();
      expect(sleep.mock.calls[0][0]).toBeGreaterThanOrEqual(3_750);
      expect(log).toHaveBeenCalledWith("Crawl worker poll failed; the next poll will retry", { errorName: "Error", errorCode: "P1001" });
    } finally {
      log.mockRestore();
    }
  });

  it("aborts active network work at the deadline and releases continuation without failure", async () => {
    vi.useFakeTimers();
    try {
      const process = vi.fn((_job, budget) => new Promise<{ state: "COMPLETED"; workUnits: number }>((_resolve, reject) => {
        budget.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }));
      const deps = dependencies({ process });
      const pending = processClaimedJob(job, deps, { deadlineAt: 100, safetyMs: 0, maxWorkUnits: 1, signal: new AbortController().signal });
      await vi.advanceTimersByTimeAsync(100);
      await expect(pending).resolves.toMatchObject({ state: "CONTINUED" });
      expect(deps.release).toHaveBeenCalledWith(job);
      expect(deps.fail).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not continue work after the lease is lost", async () => {
    vi.useFakeTimers();
    try {
      const fail = vi.fn();
      let finish!: () => void;
      const process = vi.fn((_job, budget) => new Promise<{ state: "CONTINUATION"; workUnits: number }>((resolve) => {
        expect(budget.leaseIsActive()).toBe(true);
        finish = () => resolve({ state: "CONTINUATION", workUnits: 0 });
      }));
      const deps = dependencies({ heartbeat: vi.fn().mockResolvedValue(false), fail, process });
      const pending = processClaimedJob(job, deps, { deadlineAt: 100_000, safetyMs: 0, maxWorkUnits: 1 });
      await vi.advanceTimersByTimeAsync(20_000);
      finish();
      await expect(pending).resolves.toMatchObject({ state: "LOST_LEASE" });
      expect(fail).not.toHaveBeenCalled();
      expect(deps.release).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
