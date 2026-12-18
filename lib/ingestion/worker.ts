import type { ClaimedCrawlJob } from "./jobs";
import { claimCrawlJob, heartbeatCrawlJob, recordCrawlJobFailure, recoverExpiredCrawlJobs, CRAWL_JOB_LEASE_MS, PermanentIngestionError, LostCrawlLeaseError } from "./jobs";
import { processCrawlJobBatch, type IngestionBatchResult } from "./process-batch";
import { releaseCrawlJobForContinuation } from "./checkpoint";
import { WorkInterruptionError } from "./fetch-safe";
import { AIProviderError } from "../ai/errors";

const POLL_INTERVAL_MS = 2_000;
const POLL_FAILURE_BACKOFF_BASE_MS = 5_000;
const POLL_FAILURE_BACKOFF_MAX_MS = 60_000;
const LEASE_HEARTBEAT_MS = Math.floor(CRAWL_JOB_LEASE_MS / 3);
const DEFAULT_JOB_BUDGET_MS = 40_000;
const DEADLINE_SAFETY_MS = 5_000;
const MIN_WORKER_BATCH_DURATION_MS = 50_001;
const MAX_WORKER_BATCH_DURATION_MS = 600_000;

function boundedEnv(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function workerBatchConfigFromEnv(): Required<Pick<WorkerBatchOptions, "maxJobs" | "maxDurationMs" | "maxWorkUnitsPerJob">> {
  return {
    maxJobs: boundedEnv("INGESTION_WORKER_MAX_JOBS", 10, 1, 100),
    maxDurationMs: boundedEnv("INGESTION_WORKER_MAX_DURATION_MS", 60_000, MIN_WORKER_BATCH_DURATION_MS, MAX_WORKER_BATCH_DURATION_MS),
    maxWorkUnitsPerJob: boundedEnv("INGESTION_WORKER_MAX_WORK_UNITS", 10, 1, 100),
  };
}

export type WorkerBatchOptions = { maxJobs?: number; maxDurationMs?: number; maxWorkUnitsPerJob?: number; deadlineSafetyMs?: number; minJobBudgetMs?: number; onJobClaimed?: (jobId: string) => void };
export type WorkerBatchResult = { claimed: number; completed: number; continued: number; retried: number; failed: number; lostLease: number; recovered: number; workUnits: number; durationMs: number };
export type WorkerDependencies = {
  claim: typeof claimCrawlJob;
  heartbeat: typeof heartbeatCrawlJob;
  recoverExpired: typeof recoverExpiredCrawlJobs;
  fail: typeof recordCrawlJobFailure;
  process: typeof processCrawlJobBatch;
  release: typeof releaseCrawlJobForContinuation;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
};

export function pollFailureDelayMs(failureStreak: number, random = Math.random()): number {
  const exponent = Math.max(0, Math.min(30, Math.floor(failureStreak)));
  const cap = Math.min(POLL_FAILURE_BACKOFF_MAX_MS, POLL_FAILURE_BACKOFF_BASE_MS * 2 ** exponent);
  const jitter = 0.75 + Math.max(0, Math.min(1, random)) * 0.5;
  return Math.min(POLL_FAILURE_BACKOFF_MAX_MS, Math.floor(cap * jitter));
}

function safePollError(error: unknown) {
  if (!error || typeof error !== "object") return { errorName: "UnknownError" };
  const value = error as { name?: unknown; code?: unknown; meta?: { code?: unknown; driverAdapterError?: { cause?: { code?: unknown } } } };
  const errorName = typeof value.name === "string" && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(value.name) ? value.name : "UnknownError";
  const code = [value.code, value.meta?.code, value.meta?.driverAdapterError?.cause?.code]
    .find((item): item is string => typeof item === "string" && /^[A-Za-z0-9_]{1,32}$/.test(item));
  return { errorName, ...(code ? { errorCode: code } : {}) };
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve();
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
});

const defaults: WorkerDependencies = {
  claim: claimCrawlJob,
  heartbeat: heartbeatCrawlJob,
  recoverExpired: recoverExpiredCrawlJobs,
  fail: recordCrawlJobFailure,
  process: processCrawlJobBatch,
  release: releaseCrawlJobForContinuation,
  sleep,
  now: Date.now,
};

export async function processClaimedJob(job: ClaimedCrawlJob, deps: WorkerDependencies = defaults, options: { deadlineAt: number; safetyMs: number; maxWorkUnits: number; signal?: AbortSignal }) {
  let lostLease = false;
  let heartbeatInFlight = false;
  const workController = new AbortController();
  const workDeadlineAt = options.deadlineAt - options.safetyMs;
  const shutdown = () => workController.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", shutdown, { once: true });
  if (options.signal?.aborted) shutdown();
  const deadlineTimer = setTimeout(() => {
    workController.abort();
  }, Math.max(0, workDeadlineAt - deps.now()));
  const heartbeatTimer = setInterval(() => {
    if (heartbeatInFlight) return;
    heartbeatInFlight = true;
    void deps.heartbeat(job).then((active) => { if (!active) lostLease = true; })
      .catch(() => { /* the database lease remains authoritative during transient heartbeat errors */ })
      .finally(() => { heartbeatInFlight = false; });
  }, LEASE_HEARTBEAT_MS);
  try {
    const result: IngestionBatchResult = await deps.process(job, {
      maxWorkUnits: options.maxWorkUnits,
      shouldContinue: (minimumRemainingMs = DEFAULT_JOB_BUDGET_MS) => !lostLease && !workController.signal.aborted && deps.now() + minimumRemainingMs + options.safetyMs < options.deadlineAt,
      leaseIsActive: () => !lostLease,
      signal: workController.signal,
      deadlineAt: workDeadlineAt,
    });
    if (lostLease) return { state: "LOST_LEASE" as const, workUnits: result.workUnits };
    if (result.state === "CONTINUATION") {
      const released = await deps.release(job);
      return { state: released ? "CONTINUED" as const : "LOST_LEASE" as const, workUnits: result.workUnits };
    }
    return { state: result.state, workUnits: result.workUnits };
  } catch (error) {
    if (lostLease || error instanceof LostCrawlLeaseError) return { state: "LOST_LEASE" as const, workUnits: 0 };
    if (workController.signal.aborted || error instanceof WorkInterruptionError) {
      const released = await deps.release(job);
      return { state: released ? "CONTINUED" as const : "LOST_LEASE" as const, workUnits: 0 };
    }
    const errorName = error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error.name) ? error.name : "UnknownError";
    const recorded = await deps.fail(job, error);
    if (!recorded) return { state: "LOST_LEASE" as const, workUnits: 0 };
    const terminal = error instanceof PermanentIngestionError || job.attempts + 1 >= job.maxAttempts || (error instanceof Error && error.message === "No crawlable content found");
    console.error(JSON.stringify({
      event: "ingestion_job_attempt_failed",
      jobId: job.id,
      errorName,
      category: error instanceof AIProviderError ? "embedding_provider" : error instanceof PermanentIngestionError ? "permanent_ingestion" : "transient_ingestion",
      outcome: terminal ? "failed" : "retry_scheduled",
      nextAttempt: job.attempts + 1,
      maxAttempts: job.maxAttempts,
    }));
    return { state: terminal ? "FAILED" as const : "RETRIED" as const, workUnits: 0 };
  } finally {
    clearTimeout(deadlineTimer);
    clearInterval(heartbeatTimer);
    options.signal?.removeEventListener("abort", shutdown);
  }
}

export async function processWorkerBatch(options: WorkerBatchOptions = {}, overrides: Partial<WorkerDependencies> = {}, signal?: AbortSignal): Promise<WorkerBatchResult> {
  const deps = { ...defaults, ...overrides };
  const startedAt = deps.now();
  const requestedDuration = options.maxDurationMs;
  const maxDurationMs = Number.isSafeInteger(requestedDuration) && requestedDuration! >= MIN_WORKER_BATCH_DURATION_MS && requestedDuration! <= MAX_WORKER_BATCH_DURATION_MS
    ? requestedDuration!
    : 60_000;
  const deadlineAt = startedAt + maxDurationMs;
  const safetyOption = options.deadlineSafetyMs;
  const safetyMs = Number.isSafeInteger(safetyOption) && safetyOption! >= 0 && safetyOption! <= 30_000 ? safetyOption! : DEADLINE_SAFETY_MS;
  const maxJobsOption = options.maxJobs;
  const maxJobs = Number.isSafeInteger(maxJobsOption) && maxJobsOption! >= 0 && maxJobsOption! <= 100 ? maxJobsOption! : 5;
  const workUnitsOption = options.maxWorkUnitsPerJob;
  const maxWorkUnits = Number.isSafeInteger(workUnitsOption) && workUnitsOption! >= 1 && workUnitsOption! <= 100 ? workUnitsOption! : 10;
  const minJobBudgetOption = options.minJobBudgetMs;
  const minJobBudgetMs = Number.isSafeInteger(minJobBudgetOption) && minJobBudgetOption! >= 0 && minJobBudgetOption! <= maxDurationMs ? minJobBudgetOption! : DEFAULT_JOB_BUDGET_MS;
  const result: WorkerBatchResult = { claimed: 0, completed: 0, continued: 0, retried: 0, failed: 0, lostLease: 0, recovered: 0, workUnits: 0, durationMs: 0 };

  if (!signal?.aborted) result.recovered = await deps.recoverExpired();
  while (result.claimed < maxJobs && !signal?.aborted && deps.now() + minJobBudgetMs + safetyMs < deadlineAt) {
    const job = await deps.claim();
    if (!job) break;
    result.claimed++;
    options.onJobClaimed?.(job.id);
    const processed = await processClaimedJob(job, deps, { deadlineAt, safetyMs, maxWorkUnits, signal });
    result.workUnits += processed.workUnits;
    if (processed.state === "COMPLETED") result.completed++;
    else if (processed.state === "CONTINUED") result.continued++;
    else if (processed.state === "RETRIED") result.retried++;
    else if (processed.state === "FAILED") result.failed++;
    else result.lostLease++;
  }
  result.durationMs = Math.max(0, deps.now() - startedAt);
  return result;
}

export async function runWorker(signal: AbortSignal, overrides: Partial<WorkerDependencies> = {}) {
  const deps = { ...defaults, ...overrides };
  let failureStreak = 0;
  while (!signal.aborted) {
    try {
      const batch = await processWorkerBatch(workerBatchConfigFromEnv(), deps, signal);
      failureStreak = 0;
      if (!batch.claimed && !signal.aborted) await deps.sleep(POLL_INTERVAL_MS, signal);
    } catch (error) {
      console.error("Crawl worker poll failed; the next poll will retry", safePollError(error));
      if (!signal.aborted) await deps.sleep(pollFailureDelayMs(failureStreak++), signal);
    }
  }
}
