import { randomUUID, timingSafeEqual } from "node:crypto";
import { getEmbeddingConfig } from "../../../../lib/ai/config";
import { getDatabaseDiagnostics } from "../../../../lib/db-diagnostics";
import { processWorkerBatch } from "../../../../lib/ingestion/worker";

export const maxDuration = 60;

const CRON_BATCH_OPTIONS = {
  maxJobs: 1,
  maxDurationMs: 58_000,
  maxWorkUnitsPerJob: 1,
  deadlineSafetyMs: 8_000,
  minJobBudgetMs: 1_000,
} as const;

function hasValidBearer(request: Request, secret: string) {
  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(authorization);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export async function POST(request: Request) {
  const invocationId = request.headers.get("x-vercel-id")?.replace(/[^A-Za-z0-9:_-]/g, "").slice(0, 96) || randomUUID();
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasValidBearer(request, secret))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.DATABASE_URL?.trim())
    return Response.json({ error: "Ingestion processor is not configured" }, { status: 503 });
  try {
    getEmbeddingConfig();
  } catch {
    return Response.json({ error: "Ingestion processor is not configured" }, { status: 503 });
  }

  try {
    let databaseDiagnostics: Awaited<ReturnType<typeof getDatabaseDiagnostics>> | undefined;
    try {
      databaseDiagnostics = await getDatabaseDiagnostics();
      console.info(JSON.stringify({ event: "ingestion_cron_started", invocationId, ...databaseDiagnostics }));
    } catch (error) {
      console.warn(JSON.stringify({ event: "ingestion_cron_diagnostics_failed", invocationId, errorName: error instanceof Error ? error.name : "UnknownError" }));
    }
    const claimedJobIds: string[] = [];
    const result = await processWorkerBatch({ ...CRON_BATCH_OPTIONS, onJobClaimed: (jobId) => claimedJobIds.push(jobId) });
    console.info(JSON.stringify({
      event: "ingestion_cron_completed",
      invocationId,
      databaseFingerprint: databaseDiagnostics?.databaseFingerprint ?? null,
      eligibleQueuedCount: databaseDiagnostics?.eligibleQueuedCount ?? null,
      claimedJobIds,
      workerResult: result,
      eligibleButUnclaimed: Boolean(databaseDiagnostics?.eligibleQueuedCount && !result.claimed),
    }));
    return Response.json({ ok: true, ...result });
  } catch (error) {
    const diagnostic = error && typeof error === "object"
      ? (() => {
          const metadata = "meta" in error && error.meta && typeof error.meta === "object" ? error.meta : undefined;
          const adapterError = metadata && "driverAdapterError" in metadata && metadata.driverAdapterError && typeof metadata.driverAdapterError === "object"
            ? metadata.driverAdapterError
            : undefined;
          const databaseCause = adapterError && "cause" in adapterError && adapterError.cause && typeof adapterError.cause === "object"
            ? adapterError.cause
            : undefined;
          const errorMessage = "message" in error && typeof error.message === "string" ? error.message : "";
          return {
          name: "name" in error && typeof error.name === "string" ? error.name : "UnknownError",
          code: "code" in error && typeof error.code === "string" ? error.code : undefined,
          metadataKeys: metadata ? Object.keys(metadata) : [],
          databaseCode: metadata && "code" in metadata && (typeof metadata.code === "string" || typeof metadata.code === "number")
            ? String(metadata.code)
            : adapterError && "code" in adapterError && (typeof adapterError.code === "string" || typeof adapterError.code === "number")
              ? String(adapterError.code)
              : databaseCause && "originalCode" in databaseCause && typeof databaseCause.originalCode === "string"
                ? databaseCause.originalCode
                : undefined,
          sqlState: errorMessage.match(/Code:\s*([A-Z0-9_-]{1,12})\b/i)?.[1],
          };
        })()
      : { name: "UnknownError", metadataKeys: [] };
    console.error(JSON.stringify({ event: "ingestion_cron_failed", invocationId, diagnostic }));
    return Response.json({ error: "Ingestion batch failed" }, { status: 500 });
  }
}
