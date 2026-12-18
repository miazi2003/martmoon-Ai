import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const schemaPath = new URL("../prisma/schema.prisma", import.meta.url);
const durableJobMigrationPath = new URL("../prisma/migrations/20261217100000_durable_crawl_jobs/migration.sql", import.meta.url);
const safetyMigrationPath = new URL("../prisma/migrations/20261219120000_ingestion_safety_constraints/migration.sql", import.meta.url);

describe("Prisma schema and migration consistency", () => {
  it("represents every Prisma-supported index from the durable-job migration", async () => {
    const [schema, migration] = await Promise.all([readFile(schemaPath, "utf8"), readFile(durableJobMigrationPath, "utf8")]);
    expect(migration).toContain('ON "CrawlJob"("status", "nextRetryAt", "createdAt")');
    expect(migration).toContain('ON "CrawlJob"("status", "leaseExpiresAt")');
    const crawlJobModel = schema.slice(schema.indexOf("model CrawlJob"), schema.indexOf("model CrawlTask"));
    expect(crawlJobModel).toContain("@@index([status, nextRetryAt, createdAt])");
    expect(crawlJobModel).toContain("@@index([status, leaseExpiresAt])");
    expect(crawlJobModel).toContain("robotsRules  Json?");
  });

  it("documents the partial active-job uniqueness constraint in SQL, not as a Prisma full unique", async () => {
    const [schema, migration] = await Promise.all([readFile(schemaPath, "utf8"), readFile(safetyMigrationPath, "utf8")]);
    expect(migration).toContain('CREATE UNIQUE INDEX "CrawlJob_one_active_per_website_key"');
    expect(migration).toContain("WHERE \"status\" IN ('QUEUED'::\"CrawlStatus\", 'RUNNING'::\"CrawlStatus\")");
    expect(migration).toContain("HAVING COUNT(*) > 1");
    const crawlJobModel = schema.slice(schema.indexOf("model CrawlJob"), schema.indexOf("model CrawlTask"));
    expect(crawlJobModel).not.toContain("@@unique([websiteId, status])");
  });
});
