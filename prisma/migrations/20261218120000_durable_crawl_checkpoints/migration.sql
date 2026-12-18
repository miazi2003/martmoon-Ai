CREATE TYPE "CrawlTaskKind" AS ENUM ('PAGE', 'SITEMAP', 'FEED', 'CHUNK');
CREATE TYPE "CrawlTaskStatus" AS ENUM ('PENDING', 'COMPLETED', 'SKIPPED');

CREATE TABLE "CrawlTask" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" "CrawlTaskKind" NOT NULL,
    "status" "CrawlTaskStatus" NOT NULL DEFAULT 'PENDING',
    "url" TEXT NOT NULL,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "chunkIndex" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT,
    "contentHash" TEXT,
    "title" TEXT,
    "metadata" JSONB,
    "errorMessage" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CrawlTask_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CrawlTask_jobId_url_kind_chunkIndex_key"
    ON "CrawlTask"("jobId", "url", "kind", "chunkIndex");
CREATE INDEX "CrawlTask_jobId_status_createdAt_idx"
    ON "CrawlTask"("jobId", "status", "createdAt");

ALTER TABLE "CrawlTask"
    ADD CONSTRAINT "CrawlTask_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "CrawlJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
