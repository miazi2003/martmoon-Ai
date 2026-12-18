import type { ClaimedCrawlJob } from "./jobs";
import { claimCrawlJob, failExhaustedExpiredJobs, heartbeatCrawlJob, recordCrawlJobFailure, CRAWL_JOB_LEASE_MS } from "./jobs";
import { ingestWebsite } from "./ingest";

const POLL_INTERVAL_MS = 2_000;

export type WorkerDependencies = {
  claim: typeof claimCrawlJob;
  heartbeat: typeof heartbeatCrawlJob;
  failExpired: typeof failExhaustedExpiredJobs;
  fail: typeof recordCrawlJobFailure;
  ingest: typeof ingestWebsite;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve();
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
});

const defaults: WorkerDependencies = { claim: claimCrawlJob, heartbeat: heartbeatCrawlJob, failExpired: failExhaustedExpiredJobs, fail: recordCrawlJobFailure, ingest: ingestWebsite, sleep };

export async function processClaimedJob(job: ClaimedCrawlJob, deps: WorkerDependencies = defaults) {
  const controller = new AbortController();
  let lostLease = false;
  let heartbeatInFlight = false;
  const heartbeatTimer = setInterval(() => {
    if (heartbeatInFlight) return;
    heartbeatInFlight = true;
    void deps.heartbeat(job).then((active) => {
      if (!active) { lostLease = true; controller.abort(); }
    }).catch(() => { /* transient heartbeat failures are covered by the lease */ }).finally(() => { heartbeatInFlight = false; });
  }, Math.floor(CRAWL_JOB_LEASE_MS / 3));
  try {
    await deps.ingest(job.websiteId, job.userId, job.id, job.leaseToken, () => !lostLease);
  } catch (error) {
    if (!lostLease) await deps.fail(job, error);
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export async function runWorker(signal: AbortSignal, overrides: Partial<WorkerDependencies> = {}) {
  const deps = { ...defaults, ...overrides };
  while (!signal.aborted) {
    try {
      await deps.failExpired();
      const job = await deps.claim();
      if (job) {
        await processClaimedJob(job, deps);
        continue;
      }
    } catch {
      console.error("Crawl worker poll failed; the next poll will retry");
    }
    await deps.sleep(POLL_INTERVAL_MS, signal);
  }
}
