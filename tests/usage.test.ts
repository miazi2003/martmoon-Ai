import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildUsageScopeKey, usagePeriodStarts } from "../lib/usage/service";
import { generateApiKey } from "../lib/security/generate-api-key";
import { createHash } from "node:crypto";

describe("usage and API key foundations", () => {
  it("generates a secret whose stored hash can authenticate it", () => {
    const generated = generateApiKey();
    expect(generated.secret).toMatch(/^wa_live_/);
    expect(generated.keyHash).toBe(
      createHash("sha256").update(generated.secret).digest("hex"),
    );
    expect(generated.secret).not.toBe(generated.keyHash);
  });
  it("scopes counters by user, website, API key, and source", () => {
    expect(
      buildUsageScopeKey({
        userId: "u",
        websiteId: "w",
        apiKeyId: "k",
        source: "DIRECT_API",
        requestId: "request-123",
      }),
    ).toBe("u:w:k:DIRECT_API");
    expect(
      buildUsageScopeKey({
        userId: "u",
        websiteId: "w",
        apiKeyId: null,
        source: "WIDGET",
        requestId: "request-123",
      }),
    ).toBe("u:w:account:WIDGET");
  });
  it("uses UTC daily and monthly boundaries", () => {
    const periods = usagePeriodStarts(new Date("2026-01-31T23:59:59.999Z"));
    expect(periods[0].start.toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(periods[1].start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
  it("casts nullable token parameters in finalization SQL", () => {
    const source = readFileSync("lib/usage/service.ts", "utf8");
    expect(source).toContain("CAST(${result.inputTokens ?? null} AS INTEGER)");
    expect(source).toContain("CAST(${result.outputTokens ?? null} AS INTEGER)");
    expect(source).toContain("CAST(${totalTokens} AS INTEGER)");
  });
});
