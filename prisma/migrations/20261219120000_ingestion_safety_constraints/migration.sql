ALTER TABLE "CrawlJob" ADD COLUMN "robotsRules" JSONB;
ALTER TABLE "CrawlTask"
  ADD COLUMN "embedding" JSONB,
  ADD COLUMN "embeddingModel" TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "CrawlJob"
    WHERE "status" IN ('QUEUED'::"CrawlStatus", 'RUNNING'::"CrawlStatus")
    GROUP BY "websiteId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce one active CrawlJob per website: resolve existing QUEUED/RUNNING duplicates first';
  END IF;
END $$;

CREATE UNIQUE INDEX "CrawlJob_one_active_per_website_key"
  ON "CrawlJob"("websiteId")
  WHERE "status" IN ('QUEUED'::"CrawlStatus", 'RUNNING'::"CrawlStatus");
