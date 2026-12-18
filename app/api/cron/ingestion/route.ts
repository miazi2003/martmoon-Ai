import { timingSafeEqual } from "node:crypto";
import { getEmbeddingConfig } from "../../../../lib/ai/config";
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
    const result = await processWorkerBatch(CRON_BATCH_OPTIONS);
    return Response.json({ ok: true, ...result });
  } catch {
    return Response.json({ error: "Ingestion batch failed" }, { status: 500 });
  }
}
