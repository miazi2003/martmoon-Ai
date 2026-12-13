CREATE TYPE "UsageSource" AS ENUM ('DIRECT_API', 'WIDGET');
CREATE TYPE "UsageStatus" AS ENUM ('SUCCESS', 'FAILED', 'REJECTED_QUOTA');
CREATE TYPE "UsagePeriod" AS ENUM ('DAILY', 'MONTHLY');

ALTER TABLE "UsageRecord" DROP COLUMN "periodStart";
ALTER TABLE "UsageRecord" DROP COLUMN "requestCount";
ALTER TABLE "UsageRecord" DROP COLUMN "tokenCount";
ALTER TABLE "UsageRecord" DROP COLUMN "updatedAt";
ALTER TABLE "UsageRecord" ADD COLUMN "requestId" TEXT;
ALTER TABLE "UsageRecord" ADD COLUMN "source" "UsageSource";
ALTER TABLE "UsageRecord" ADD COLUMN "status" "UsageStatus";
ALTER TABLE "UsageRecord" ADD COLUMN "provider" TEXT;
ALTER TABLE "UsageRecord" ADD COLUMN "model" TEXT;
ALTER TABLE "UsageRecord" ADD COLUMN "inputTokens" INTEGER;
ALTER TABLE "UsageRecord" ADD COLUMN "outputTokens" INTEGER;
ALTER TABLE "UsageRecord" ADD COLUMN "totalTokens" INTEGER;
ALTER TABLE "UsageRecord" ADD COLUMN "failureCode" TEXT;

ALTER TABLE "UsageRecord" ALTER COLUMN "requestId" SET NOT NULL;
ALTER TABLE "UsageRecord" ALTER COLUMN "source" SET NOT NULL;
ALTER TABLE "UsageRecord" ALTER COLUMN "status" SET NOT NULL;
CREATE UNIQUE INDEX "UsageRecord_requestId_key" ON "UsageRecord"("requestId");
CREATE INDEX "UsageRecord_userId_createdAt_idx" ON "UsageRecord"("userId", "createdAt");
CREATE INDEX "UsageRecord_websiteId_createdAt_idx" ON "UsageRecord"("websiteId", "createdAt");
CREATE INDEX "UsageRecord_status_createdAt_idx" ON "UsageRecord"("status", "createdAt");

CREATE TABLE "UsageCounter" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "websiteId" TEXT,
    "scopeKey" TEXT NOT NULL,
    "period" "UsagePeriod" NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "totalTokens" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UsageCounter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UsageCounter_userId_scopeKey_period_periodStart_key" ON "UsageCounter"("userId", "scopeKey", "period", "periodStart");
CREATE INDEX "UsageCounter_userId_periodStart_idx" ON "UsageCounter"("userId", "periodStart");
CREATE INDEX "UsageCounter_websiteId_periodStart_idx" ON "UsageCounter"("websiteId", "periodStart");
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
