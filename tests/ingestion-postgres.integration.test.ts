import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";

const testDatabaseUrl = process.env.INGESTION_TEST_DATABASE_URL;
const integration = describe.skipIf(!testDatabaseUrl);
let pool: Pool;
const schema = `ingestion_test_${randomUUID().replaceAll("-", "")}`;
const quotedSchema = `"${schema}"`;

function claimSql(token: string) {
  return `WITH candidate AS (
    SELECT "id" FROM ${quotedSchema}."CrawlJob"
    WHERE "status" = 'QUEUED'::${quotedSchema}."CrawlStatus"
      AND "attempts" < "maxAttempts"
      AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= NOW())
    ORDER BY "createdAt" ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE ${quotedSchema}."CrawlJob" AS job
  SET "status" = 'RUNNING'::${quotedSchema}."CrawlStatus", "leaseToken" = '${token}'
  FROM candidate
  WHERE job."id" = candidate."id"
  RETURNING job."id"`;
}

async function connect(): Promise<PoolClient> {
  return pool.connect();
}

beforeAll(async () => {
  if (!testDatabaseUrl) return;
  const parsed = new URL(testDatabaseUrl);
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(parsed.hostname) || !/test/i.test(parsed.pathname))
    throw new Error("INGESTION_TEST_DATABASE_URL must point to a local database with 'test' in its name");
  pool = new Pool({ connectionString: testDatabaseUrl, max: 4 });
  await pool.query(`CREATE SCHEMA ${quotedSchema}`);
  await pool.query(`CREATE TYPE ${quotedSchema}."CrawlStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')`);
  await pool.query(`CREATE TABLE ${quotedSchema}."CrawlJob" (
    "id" TEXT PRIMARY KEY, "websiteId" TEXT NOT NULL, "status" ${quotedSchema}."CrawlStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0, "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMPTZ, "leaseToken" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`CREATE UNIQUE INDEX "one_active_per_website" ON ${quotedSchema}."CrawlJob"("websiteId") WHERE "status" IN ('QUEUED'::${quotedSchema}."CrawlStatus", 'RUNNING'::${quotedSchema}."CrawlStatus")`);
  await pool.query(`INSERT INTO ${quotedSchema}."CrawlJob"("id", "websiteId", "status") VALUES ('job-1', 'site-1', 'QUEUED')`);
});

afterAll(async () => {
  if (!testDatabaseUrl || !pool) return;
  try { await pool.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`); }
  finally { await pool.end(); }
});

integration("PostgreSQL queue concurrency (local integration database)", () => {
  it("uses SKIP LOCKED so concurrent workers cannot claim one row twice", async () => {
    const workerA = await connect();
    const workerB = await connect();
    try {
      await workerA.query("BEGIN");
      await workerB.query("BEGIN");
      const first = await workerA.query(claimSql("worker-a"));
      const second = await workerB.query(claimSql("worker-b"));
      expect(first.rows).toHaveLength(1);
      expect(second.rows).toHaveLength(0);
      await workerA.query("COMMIT");
      await workerB.query("COMMIT");
    } finally {
      await workerA.release();
      await workerB.release();
    }
  });

  it("atomically rejects a second active job for the same website", async () => {
    await pool.query(`UPDATE ${quotedSchema}."CrawlJob" SET "status" = 'COMPLETED' WHERE "id" = 'job-1'`);
    const outcomes = await Promise.allSettled([
      pool.query(`INSERT INTO ${quotedSchema}."CrawlJob"("id", "websiteId", "status") VALUES ('job-2', 'site-2', 'QUEUED')`),
      pool.query(`INSERT INTO ${quotedSchema}."CrawlJob"("id", "websiteId", "status") VALUES ('job-3', 'site-2', 'QUEUED')`),
    ]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejection = outcomes.find((result) => result.status === "rejected");
    expect(rejection?.status === "rejected" && (rejection.reason as { code?: string }).code).toBe("23505");
  });
});
