ALTER TABLE "CrawlJob"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN "leaseToken" TEXT,
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "heartbeatAt" TIMESTAMP(3);

CREATE INDEX "CrawlJob_status_nextRetryAt_createdAt_idx"
  ON "CrawlJob"("status", "nextRetryAt", "createdAt");
CREATE INDEX "CrawlJob_status_leaseExpiresAt_idx"
  ON "CrawlJob"("status", "leaseExpiresAt");
