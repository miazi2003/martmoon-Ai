import { createHash } from "node:crypto";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "./db";

type DatabaseDiagnosticRow = {
  databaseName: string;
  schemaName: string;
  roleName: string;
  databaseOid: string;
  eligibleQueuedCount: number;
};

/** Safe runtime identity and queue visibility diagnostics; never returns connection details. */
export async function getDatabaseDiagnostics() {
  const [row] = await prisma.$queryRaw<DatabaseDiagnosticRow[]>(Prisma.sql`
    SELECT current_database()::text AS "databaseName",
      current_schema()::text AS "schemaName",
      current_user::text AS "roleName",
      (SELECT oid::text FROM pg_database WHERE datname = current_database()) AS "databaseOid",
      (SELECT COUNT(*)::int FROM "CrawlJob"
        WHERE "status"::text = 'QUEUED'
          AND "attempts" < "maxAttempts"
          AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= NOW())) AS "eligibleQueuedCount"
  `);
  if (!row) throw new Error("Database diagnostics returned no identity");

  const databaseFingerprint = createHash("sha256")
    .update([row.databaseOid, row.databaseName, row.schemaName, row.roleName].join("\u0000"))
    .digest("hex")
    .slice(0, 16);

  return { databaseFingerprint, eligibleQueuedCount: row.eligibleQueuedCount };
}
