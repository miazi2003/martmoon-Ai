ALTER TABLE "UsageCounter" ADD COLUMN "apiKeyId" TEXT;
ALTER TABLE "UsageCounter" ADD COLUMN "source" "UsageSource" NOT NULL DEFAULT 'DIRECT_API';
CREATE INDEX "UsageCounter_apiKeyId_periodStart_idx" ON "UsageCounter"("apiKeyId", "periodStart");
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
