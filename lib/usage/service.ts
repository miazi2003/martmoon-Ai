import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { getPlan } from "../subscriptions/plans";

export type UsageSource = "DIRECT_API" | "WIDGET";
export type ReservationInput = {
  requestId: string;
  userId: string;
  websiteId: string;
  apiKeyId?: string | null;
  source: UsageSource;
};
export type UsageReservation = {
  accepted: boolean;
  duplicate: boolean;
  status: string;
};

export function usagePeriodStarts(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  return [
    { period: "DAILY" as const, start: new Date(Date.UTC(year, month, day)) },
    { period: "MONTHLY" as const, start: new Date(Date.UTC(year, month, 1)) },
  ];
}
export function buildUsageScopeKey(input: ReservationInput) {
  return `${input.userId}:${input.websiteId}:${input.apiKeyId || "account"}:${input.source}`;
}

export async function reserveUsage(
  input: ReservationInput,
): Promise<UsageReservation> {
  if (!/^[A-Za-z0-9._:-]{8,200}$/.test(input.requestId))
    throw new Error("Invalid request ID");
  const key = buildUsageScopeKey(input);
  return prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { userId: input.userId },
    });
    const active =
      subscription &&
      subscription.status === "ACTIVE" &&
      !subscription.cancelledAt &&
      (!subscription.expiresAt || subscription.expiresAt > new Date())
        ? getPlan(subscription.plan)
        : getPlan("FREE");
    const quota = active.active ? active : getPlan("FREE");
    const existing = await tx.usageRecord.findUnique({
      where: { requestId: input.requestId },
      select: { status: true },
    });
    if (existing)
      return { accepted: false, duplicate: true, status: existing.status };
    const reservedPeriods: ReturnType<typeof usagePeriodStarts> = [];
    for (const current of usagePeriodStarts()) {
      const limit =
        current.period === "DAILY"
          ? quota.dailyRequests
          : quota.monthlyRequests;
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO "UsageCounter" ("id","userId","websiteId","apiKeyId","scopeKey","source","period","periodStart","updatedAt") VALUES (${crypto.randomUUID()},${input.userId},${input.websiteId},${input.apiKeyId || null},${key},${input.source},${current.period},${current.start},NOW()) ON CONFLICT ("userId","scopeKey","period","periodStart") DO NOTHING`,
      );
      const rows = await tx.$queryRaw<Array<{ requestCount: number }>>(
        Prisma.sql`UPDATE "UsageCounter" SET "requestCount" = "requestCount" + 1, "updatedAt" = NOW() WHERE "userId"=${input.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start} AND "requestCount" < ${limit} RETURNING "requestCount"`,
      );
      if (!rows.length) {
        for (const previous of reservedPeriods)
          await tx.$executeRaw(
            Prisma.sql`UPDATE "UsageCounter" SET "requestCount"=GREATEST("requestCount"-1,0),"updatedAt"=NOW() WHERE "userId"=${input.userId} AND "scopeKey"=${key} AND "period"=${previous.period} AND "periodStart"=${previous.start}`,
          );
        await tx.usageRecord.create({
          data: {
            userId: input.userId,
            websiteId: input.websiteId,
            apiKeyId: input.apiKeyId,
            requestId: input.requestId,
            source: input.source,
            status: "REJECTED_QUOTA",
            failureCode: `${current.period.toLowerCase()}_request_quota`,
          },
        });
        return { accepted: false, duplicate: false, status: "REJECTED_QUOTA" };
      }
      reservedPeriods.push(current);
      const tokenLimit =
        current.period === "DAILY" ? quota.dailyTokens : quota.monthlyTokens;
      if (tokenLimit !== null) {
        const tokenRows = await tx.$queryRaw<
          Array<{ totalTokens: number | null }>
        >(
          Prisma.sql`SELECT "totalTokens" FROM "UsageCounter" WHERE "userId"=${input.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start}`,
        );
        if ((tokenRows[0]?.totalTokens || 0) >= tokenLimit) {
          for (const previous of reservedPeriods)
            await tx.$executeRaw(
              Prisma.sql`UPDATE "UsageCounter" SET "requestCount"=GREATEST("requestCount"-1,0),"updatedAt"=NOW() WHERE "userId"=${input.userId} AND "scopeKey"=${key} AND "period"=${previous.period} AND "periodStart"=${previous.start}`,
            );
          await tx.usageRecord.create({
            data: {
              userId: input.userId,
              websiteId: input.websiteId,
              apiKeyId: input.apiKeyId,
              requestId: input.requestId,
              source: input.source,
              status: "REJECTED_QUOTA",
              failureCode: `${current.period.toLowerCase()}_token_quota`,
            },
          });
          return {
            accepted: false,
            duplicate: false,
            status: "REJECTED_QUOTA",
          };
        }
      }
    }
    await tx.usageRecord.create({
      data: {
        userId: input.userId,
        websiteId: input.websiteId,
        apiKeyId: input.apiKeyId,
        requestId: input.requestId,
        source: input.source,
        status: "RESERVED",
      },
    });
    return { accepted: true, duplicate: false, status: "RESERVED" };
  });
}

export async function finalizeUsage(
  requestId: string,
  result: {
    status: "SUCCESS" | "FAILED";
    provider?: string;
    model?: string;
    inputTokens?: number | null;
    outputTokens?: number | null;
    failureCode?: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.usageRecord.findUnique({ where: { requestId } });
    if (!event || event.status !== "RESERVED") return event;
    const totalTokens =
      event.inputTokens == null &&
      event.outputTokens == null &&
      result.inputTokens == null &&
      result.outputTokens == null
        ? null
        : (result.inputTokens ?? 0) + (result.outputTokens ?? 0);
    await tx.usageRecord.update({
      where: { requestId },
      data: {
        status: result.status,
        provider: result.provider,
        model: result.model,
        inputTokens: result.inputTokens ?? null,
        outputTokens: result.outputTokens ?? null,
        totalTokens,
        failureCode: result.failureCode,
      },
    });
    if (result.status === "FAILED") {
      const key = `${event.userId}:${event.websiteId}:${event.apiKeyId || "account"}:${event.source}`;
      for (const current of usagePeriodStarts(event.createdAt))
        await tx.$executeRaw(
          Prisma.sql`UPDATE "UsageCounter" SET "requestCount"=GREATEST("requestCount"-1,0),"updatedAt"=NOW() WHERE "userId"=${event.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start}`,
        );
    } else {
      const key = `${event.userId}:${event.websiteId}:${event.apiKeyId || "account"}:${event.source}`;
      for (const current of usagePeriodStarts(event.createdAt))
        await tx.$executeRaw(
          Prisma.sql`UPDATE "UsageCounter" SET "inputTokens"=CASE WHEN CAST(${result.inputTokens ?? null} AS INTEGER) IS NULL THEN "inputTokens" ELSE COALESCE("inputTokens",0)+CAST(${result.inputTokens ?? null} AS INTEGER) END,"outputTokens"=CASE WHEN CAST(${result.outputTokens ?? null} AS INTEGER) IS NULL THEN "outputTokens" ELSE COALESCE("outputTokens",0)+CAST(${result.outputTokens ?? null} AS INTEGER) END,"totalTokens"=CASE WHEN CAST(${totalTokens} AS INTEGER) IS NULL THEN "totalTokens" ELSE COALESCE("totalTokens",0)+CAST(${totalTokens} AS INTEGER) END,"updatedAt"=NOW() WHERE "userId"=${event.userId} AND "scopeKey"=${key} AND "period"=${current.period} AND "periodStart"=${current.start}`,
        );
    }
    return event;
  });
}

export async function usageSummary(userId: string) {
  const rows = await prisma.usageCounter.findMany({
    where: { userId },
    orderBy: { periodStart: "desc" },
    take: 100,
  });
  return rows;
}
