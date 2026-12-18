import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Vercel ingestion schedule", () => {
  it("dispatches authenticated POST batches at the Hobby-supported cadence", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      schedules: Record<string, { schedule: string; path: string; requestMethod: string }>;
    };

    expect(config.schedules["ingestion-queue-poll"]).toEqual({
      schedule: "*/15 * * * *",
      path: "/api/cron/ingestion",
      requestMethod: "POST",
    });
  });
});
