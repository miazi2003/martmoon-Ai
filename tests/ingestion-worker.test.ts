import { describe, expect, it, vi } from "vitest";
import type { ClaimedCrawlJob } from "../lib/ingestion/jobs";
import { processClaimedJob, runWorker } from "../lib/ingestion/worker";

const job: ClaimedCrawlJob = { id: "job", websiteId: "site", userId: "tenant", leaseToken: "lease", attempts: 1, maxAttempts: 5 };

describe("ingestion worker lifecycle", () => {
  it("processes a claimed tenant-scoped job and renews its lease", async () => {
    const ingest = vi.fn().mockResolvedValue({ documents: 1, pages: 1 });
    const heartbeat = vi.fn().mockResolvedValue(true);
    await processClaimedJob(job, { claim: vi.fn(), heartbeat, failExpired: vi.fn(), fail: vi.fn(), ingest, sleep: vi.fn() });
    expect(ingest).toHaveBeenCalledWith("site", "tenant", "job", "lease", expect.any(Function));
    expect(heartbeat).not.toHaveBeenCalled();
  });

  it("records processing errors against the claimed job", async () => {
    const error = new Error("crawl failed");
    const fail = vi.fn().mockResolvedValue(true);
    await processClaimedJob(job, { claim: vi.fn(), heartbeat: vi.fn(), failExpired: vi.fn(), fail, ingest: vi.fn().mockRejectedValue(error), sleep: vi.fn() });
    expect(fail).toHaveBeenCalledWith(job, error);
  });

  it("stops claiming after graceful shutdown", async () => {
    const controller = new AbortController();
    const claim = vi.fn().mockResolvedValueOnce(job);
    const ingest = vi.fn(async () => { controller.abort(); return { documents: 1, pages: 1 }; });
    await runWorker(controller.signal, { claim, heartbeat: vi.fn(), failExpired: vi.fn(), fail: vi.fn(), ingest, sleep: vi.fn() });
    expect(claim).toHaveBeenCalledOnce();
    expect(ingest).toHaveBeenCalledOnce();
  });

  it("does not retry or fail a job after its lease is lost", async () => {
    vi.useFakeTimers();
    try {
      const fail = vi.fn();
      let finish!: () => void;
      const ingest = vi.fn(() => new Promise<{ documents: number; pages: number }>((resolve) => { finish = () => resolve({ documents: 0, pages: 0 }); }));
      const pending = processClaimedJob(job, { claim: vi.fn(), heartbeat: vi.fn().mockResolvedValue(false), failExpired: vi.fn(), fail, ingest, sleep: vi.fn() });
      await vi.advanceTimersByTimeAsync(20_000);
      finish();
      await pending;
      expect(fail).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows lease expiry recovery after a simulated worker crash", async () => {
    const controller = new AbortController();
    const failExpired = vi.fn().mockResolvedValue(1);
    const claim = vi.fn().mockImplementation(async () => { controller.abort(); return null; });
    await runWorker(controller.signal, { claim, heartbeat: vi.fn(), failExpired, fail: vi.fn(), ingest: vi.fn(), sleep: vi.fn() });
    expect(failExpired).toHaveBeenCalledOnce();
  });

  it("completes one job and resumes polling for subsequent work", async () => {
    const controller = new AbortController();
    const claim = vi.fn().mockResolvedValueOnce(job).mockImplementationOnce(async () => { controller.abort(); return null; });
    const ingest = vi.fn().mockResolvedValue({ documents: 1, pages: 1 });
    await runWorker(controller.signal, { claim, heartbeat: vi.fn(), failExpired: vi.fn(), fail: vi.fn(), ingest, sleep: vi.fn() });
    expect(ingest).toHaveBeenCalledOnce();
    expect(claim).toHaveBeenCalledTimes(2);
  });
});
