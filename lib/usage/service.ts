import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";

export type UsageSource = "DIRECT_API" | "WIDGET";
export type ReservationInput = { requestId: string; userId: string; websiteId: string; apiKeyId?: string | null; source: UsageSource };
export type UsageReservation = { accepted: boolean; duplicate: boolean; status: string };

function limits() { return { daily: Number(process.env.USAGE_DAILY_REQUEST_LIMIT || 100), monthly: Number(process.env.USAGE_MONTHLY_REQUEST_LIMIT || 3000) }; }
export function usagePeriodStarts(now = new Date()) { const year = now.getUTCFullYear(); const month = now.getUTCMonth(); const day = now.getUTCDate(); return [{ period: "DAILY" as const, start: new Date(Date.UTC(year, month, day)) }, { period: "MONTHLY" as const, start: new Date(Date.UTC(year, month, 1)) }]; }
export function buildUsageScopeKey(input: ReservationInput) { return `${input.userId}:${input.websiteId}:${input.apiKeyId || "account"}:${input.source}`; }

export async function reserveUsage(input: ReservationInput): Promise<UsageReservation> {
  if (!/^[A-Za-z0-9._:-]{8,200}$/.test(input.requestId)) throw new Error("Invalid request ID");
  const key = buildUsageScopeKey(input); const quota = limits();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.usageRecord.findUnique({ where: { requestId: input.requestId }, select: { status: true } });
    if (existing) return { accepted: existing.status === "RESERVED", duplicate: true, status: existing.status };
    for (const current of usagePeriodStarts()) {
      const limit = current.period === "DAILY" ? quota.daily : quota.monthly;
      await tx.$executeRaw(Prisma.sql`INSERT INTO "UsageCounter" ("id","userId","websiteId","apiKeyId","scopeKey","source","period","periodStart","updatedAt") VALUES (${crypto.randomUUID()},${input.userId},${input.websiteId},${input.apiKeyId || null},${key},${input.source},${current.period},${current.start},NOW()) ON CONFLICT ("userId","scopeKey","period","periodStart") DO NOTHING`);
      const rows = await tx.$queryRaw<Array<{ requestCount: number }>>(Prisma.sql`UPDATE "UsageCounter" SET "requestCount" = "requestCount" + 1, "updatedAt" = NOW() WHERE "userId"=${input.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start} AND "requestCount" < ${limit} RETURNING "requestCount"`);
      if (!rows.length) {
        await tx.usageRecord.create({ data: { userId: input.userId, websiteId: input.websiteId, apiKeyId: input.apiKeyId, requestId: input.requestId, source: input.source, status: "REJECTED_QUOTA", failureCode: `${current.period.toLowerCase()}_request_quota` } });
        return { accepted: false, duplicate: false, status: "REJECTED_QUOTA" };
      }
    }
    await tx.usageRecord.create({ data: { userId: input.userId, websiteId: input.websiteId, apiKeyId: input.apiKeyId, requestId: input.requestId, source: input.source, status: "RESERVED" } });
    return { accepted: true, duplicate: false, status: "RESERVED" };
  });
}

export async function finalizeUsage(requestId: string, result: { status: "SUCCESS" | "FAILED"; provider?: string; model?: string; inputTokens?: number | null; outputTokens?: number | null; failureCode?: string }) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.usageRecord.findUnique({ where: { requestId } });
    if (!event || event.status !== "RESERVED") return event;
    const totalTokens = event.inputTokens == null && event.outputTokens == null && result.inputTokens == null && result.outputTokens == null ? null : (result.inputTokens ?? 0) + (result.outputTokens ?? 0);
    await tx.usageRecord.update({ where: { requestId }, data: { status: result.status, provider: result.provider, model: result.model, inputTokens: result.inputTokens ?? null, outputTokens: result.outputTokens ?? null, totalTokens, failureCode: result.failureCode } });
    if (result.status === "FAILED") {
      const key = `${event.userId}:${event.websiteId}:${event.apiKeyId || "account"}:${event.source}`;
      for (const current of usagePeriodStarts(event.createdAt)) await tx.$executeRaw(Prisma.sql`UPDATE "UsageCounter" SET "requestCount"=GREATEST("requestCount"-1,0),"updatedAt"=NOW() WHERE "userId"=${event.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start}`);
    } else {
      const key = `${event.userId}:${event.websiteId}:${event.apiKeyId || "account"}:${event.source}`;
      for (const current of usagePeriodStarts(event.createdAt)) await tx.$executeRaw(Prisma.sql`UPDATE "UsageCounter" SET "inputTokens"=CASE WHEN ${result.inputTokens ?? null} IS NULL THEN "inputTokens" ELSE COALESCE("inputTokens",0)+${result.inputTokens ?? null} END,"outputTokens"=CASE WHEN ${result.outputTokens ?? null} IS NULL THEN "outputTokens" ELSE COALESCE("outputTokens",0)+${result.outputTokens ?? null} END,"totalTokens"=CASE WHEN ${totalTokens} IS NULL THEN "totalTokens" ELSE COALESCE("totalTokens",0)+${totalTokens} END,"updatedAt"=NOW() WHERE "userId"=${event.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start}`);
    }
    return event;
  });
}

export async function usageSummary(userId: string) {
  const rows = await prisma.usageCounter.findMany({ where: { userId }, orderBy: { periodStart: "desc" }, take: 100 });
  return rows;
}
