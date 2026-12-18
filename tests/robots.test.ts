import { describe, expect, it, vi } from "vitest";

const { fetchSafe } = vi.hoisted(() => ({ fetchSafe: vi.fn() }));
vi.mock("../lib/ingestion/fetch-safe", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/ingestion/fetch-safe")>(),
  fetchSafe,
}));

import { PermanentIngestionError } from "../lib/ingestion/jobs";
import { SafeFetchError } from "../lib/ingestion/fetch-safe";
import { isAllowedByRobots, parseRobotsBody, readRobots } from "../lib/ingestion/robots";

describe("robots policy handling", () => {
  it("treats only a confirmed 404 as a permissive missing policy", async () => {
    fetchSafe.mockReset().mockRejectedValueOnce(new SafeFetchError("Website returned HTTP 404", 404));
    await expect(readRobots("https://example.test", "/private")).resolves.toMatchObject({ allowed: true, rules: [], sitemaps: [] });
    expect(fetchSafe).toHaveBeenCalledOnce();
  });

  it("fails closed for 403 rather than bypassing policy", async () => {
    fetchSafe.mockReset().mockRejectedValueOnce(new SafeFetchError("Website returned HTTP 403", 403));
    await expect(readRobots("https://example.test")).rejects.toBeInstanceOf(PermanentIngestionError);
    expect(fetchSafe).toHaveBeenCalledOnce();
  });

  it("retries server errors, then returns a transient failure", async () => {
    fetchSafe.mockReset().mockRejectedValue(new SafeFetchError("Website returned HTTP 503", 503));
    await expect(readRobots("https://example.test")).rejects.toMatchObject({ status: 503 });
    expect(fetchSafe).toHaveBeenCalledTimes(3);
  });

  it.each(["Website request timed out", "Website DNS resolution failed", "Website request failed"])(
    "retries transient network failure: %s",
    async (message) => {
      fetchSafe.mockReset().mockRejectedValue(new SafeFetchError(message));
      await expect(readRobots("https://example.test")).rejects.toThrow(message);
      expect(fetchSafe).toHaveBeenCalledTimes(3);
    },
  );

  it("respects disallow and the more specific allow rule", () => {
    const { rules } = parseRobotsBody("User-agent: *\nDisallow: /private\nAllow: /private/public\n");
    expect(isAllowedByRobots(rules, "/private/account")).toBe(false);
    expect(isAllowedByRobots(rules, "/private/public/article")).toBe(true);
  });
});
