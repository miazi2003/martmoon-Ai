import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryRaw } = vi.hoisted(() => ({ queryRaw: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { $queryRaw: queryRaw } }));

import { getDatabaseDiagnostics } from "../lib/db-diagnostics";

describe("safe database diagnostics", () => {
  beforeEach(() => queryRaw.mockReset());

  it("returns a stable opaque identity and the eligible queue count", async () => {
    queryRaw.mockResolvedValueOnce([{
      databaseName: "app",
      schemaName: "public",
      roleName: "app_role",
      databaseOid: "1234",
      eligibleQueuedCount: 3,
    }]);
    const result = await getDatabaseDiagnostics();
    expect(result).toMatchObject({ eligibleQueuedCount: 3 });
    expect(result.databaseFingerprint).toMatch(/^[a-f0-9]{16}$/);
    expect(JSON.stringify(result)).not.toMatch(/app_role|databaseName|1234/);
  });

  it("changes the fingerprint when the database identity changes", async () => {
    queryRaw.mockResolvedValueOnce([{ databaseName: "app", schemaName: "public", roleName: "role", databaseOid: "1", eligibleQueuedCount: 0 }]);
    queryRaw.mockResolvedValueOnce([{ databaseName: "app", schemaName: "public", roleName: "role", databaseOid: "2", eligibleQueuedCount: 0 }]);
    const first = await getDatabaseDiagnostics();
    const second = await getDatabaseDiagnostics();
    expect(first.databaseFingerprint).not.toBe(second.databaseFingerprint);
  });
});
