import { afterEach, describe, expect, it } from "vitest";

const mutableEnv = process.env as Record<string, string | undefined>;
const originalNodeEnv = mutableEnv.NODE_ENV;

import { getRenderingConfig } from "../lib/ingestion/rendering/config";
import { LocalPlaywrightRenderer, waitForDomStability } from "../lib/ingestion/rendering/local-playwright";

describe("rendering configuration", () => {
  afterEach(() => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    delete process.env.INGESTION_RENDERING_MODE;
    delete process.env.INGESTION_RENDERING_ENDPOINT;
    delete process.env.VERCEL;
    if (originalNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = originalNodeEnv;
  });

  it("is disabled by default", () => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    expect(getRenderingConfig()).toMatchObject({ enabled: false, mode: "local", timeoutMs: 15000, settleMs: 1500 });
  });

  it("rejects local development opt-in until the browser can pin validated addresses", () => {
    mutableEnv.NODE_ENV = "development";
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(() => getRenderingConfig()).toThrow("disabled until a renderer can pin");
  });

  it("keeps rendering disabled in production and Vercel regardless of opt-in", () => {
    mutableEnv.NODE_ENV = "production";
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(getRenderingConfig().enabled).toBe(false);
    mutableEnv.NODE_ENV = "development";
    process.env.VERCEL = "1";
    expect(getRenderingConfig().enabled).toBe(false);
  });
});

describe("local renderer safety", () => {
  it("refuses to launch a browser directly until IP pinning is implemented", async () => {
    await expect(new LocalPlaywrightRenderer().render({ url: "https://example.com/", origin: "https://example.com", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).rejects.toThrow("disabled until browser connections can be pinned");
  });

  it("settles after DOM stability and network quiet", async () => {
    const page = { evaluate: async () => "1:10:20" } as never;
    await expect(waitForDomStability(page, 400, undefined, () => true)).resolves.toMatchObject({ completed: true });
  });

  it("reaches the bounded deadline when the DOM keeps changing", async () => {
    const page = { evaluate: async () => "1:2:3" } as never;
    let ticks = 0;
    await expect(waitForDomStability(page, 5, () => ticks++ * 10, () => false)).resolves.toEqual({ completed: false, deadlineReached: true });
  });
});
