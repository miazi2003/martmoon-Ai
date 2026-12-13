import { describe, expect, it, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";

const findUnique = vi.fn();
const update = vi.fn();
vi.mock("../lib/db", () => ({ prisma: { apiKey: { findUnique, update } } }));
const { authenticateApiKey } = await import("../lib/security/api-key");

describe("API-key tenant isolation", () => {
  beforeEach(() => {
    findUnique.mockReset();
    update.mockReset();
  });
  it("rejects missing, revoked, and expired keys", async () => {
    await expect(authenticateApiKey(null)).resolves.toBeNull();
    findUnique.mockResolvedValueOnce({
      revokedAt: new Date(),
      expiresAt: null,
    });
    await expect(authenticateApiKey("revoked")).resolves.toBeNull();
    findUnique.mockResolvedValueOnce({
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(authenticateApiKey("expired")).resolves.toBeNull();
  });
  it("hashes the key and returns its tenant scope", async () => {
    const key = {
      id: "key-1",
      userId: "user-1",
      websiteId: "site-1",
      revokedAt: null,
      expiresAt: null,
    };
    findUnique.mockResolvedValueOnce(key);
    update.mockResolvedValueOnce(key);
    await expect(authenticateApiKey("secret-key")).resolves.toEqual(key);
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        keyHash: createHash("sha256").update("secret-key").digest("hex"),
      },
    });
    expect(update).toHaveBeenCalled();
  });
});
