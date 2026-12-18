import { afterEach, describe, expect, it, vi } from "vitest";

const { launch, resolveSafeUrl } = vi.hoisted(() => ({
  launch: vi.fn(),
  resolveSafeUrl: vi.fn(),
}));
const mutableEnv = process.env as Record<string, string | undefined>;
const originalNodeEnv = mutableEnv.NODE_ENV;
vi.mock("playwright", () => ({ chromium: { launch } }));
vi.mock("../lib/ingestion/url-safety", () => ({ resolveSafeUrl }));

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

  it("allows explicit local rendering opt-in in development", () => {
    mutableEnv.NODE_ENV = "development";
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(getRenderingConfig().enabled).toBe(true);
  });

  it("keeps rendering disabled in production regardless of opt-in", () => {
    mutableEnv.NODE_ENV = "production";
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(getRenderingConfig().enabled).toBe(false);
  });

  it("keeps rendering disabled in Vercel even if the opt-in flag is set", () => {
    mutableEnv.NODE_ENV = "development";
    process.env.VERCEL = "1";
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(getRenderingConfig().enabled).toBe(false);
  });
});

describe("local renderer safety and cleanup", () => {
  afterEach(() => {
    launch.mockReset();
    resolveSafeUrl.mockReset();
  });

  it("refuses to launch Chromium in production even when called directly", async () => {
    mutableEnv.NODE_ENV = "production";
    await expect(new LocalPlaywrightRenderer().render({ url: "https://example.com/", origin: "https://example.com", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).rejects.toThrow("disabled in production");
    expect(resolveSafeUrl).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
    if (originalNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = originalNodeEnv;
  });

  it("refuses to launch Chromium in a Vercel runtime even outside production mode", async () => {
    mutableEnv.NODE_ENV = "development";
    process.env.VERCEL = "1";
    await expect(new LocalPlaywrightRenderer().render({ url: "https://example.com/", origin: "https://example.com", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).rejects.toThrow("disabled in production");
    expect(launch).not.toHaveBeenCalled();
    delete process.env.VERCEL;
    if (originalNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = originalNodeEnv;
  });

  it("rejects unsafe initial URLs before launching a browser", async () => {
    resolveSafeUrl.mockRejectedValueOnce(new Error("Private or internal network addresses are not allowed"));
    await expect(new LocalPlaywrightRenderer().render({ url: "http://127.0.0.1", origin: "http://127.0.0.1", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).rejects.toThrow("Private or internal");
    expect(launch).not.toHaveBeenCalled();
  });

  it("returns rendered HTML and closes resources after success", async () => {
    resolveSafeUrl.mockResolvedValue({ url: new URL("https://example.com/"), address: "93.184.216.34" });
    const page = { goto: vi.fn(), content: vi.fn().mockResolvedValue("<main>Rendered content</main>"), url: vi.fn().mockReturnValue("https://example.com/") , close: vi.fn(), evaluate: vi.fn().mockResolvedValue("1:10:20"), on: vi.fn() };
    const context = { setDefaultTimeout: vi.fn(), setDefaultNavigationTimeout: vi.fn(), route: vi.fn(), newPage: vi.fn().mockResolvedValue(page), close: vi.fn() };
    const browser = { newContext: vi.fn().mockResolvedValue(context), close: vi.fn() };
    launch.mockResolvedValue(browser);
    await expect(new LocalPlaywrightRenderer().render({ url: "https://example.com/", origin: "https://example.com", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).resolves.toMatchObject({ url: "https://example.com/", html: "<main>Rendered content</main>", diagnostics: { navigationSucceeded: true } });
    expect(page.close).toHaveBeenCalled();
    expect(context.close).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it("closes resources after navigation failure", async () => {
    resolveSafeUrl.mockResolvedValue({ url: new URL("https://example.com/"), address: "93.184.216.34" });
    const page = { goto: vi.fn().mockRejectedValue(new Error("navigation timeout")), close: vi.fn(), on: vi.fn() };
    const context = { setDefaultTimeout: vi.fn(), setDefaultNavigationTimeout: vi.fn(), route: vi.fn(), newPage: vi.fn().mockResolvedValue(page), close: vi.fn() };
    const browser = { newContext: vi.fn().mockResolvedValue(context), close: vi.fn() };
    launch.mockResolvedValue(browser);
    await expect(new LocalPlaywrightRenderer().render({ url: "https://example.com/", origin: "https://example.com", timeoutMs: 1000, maxResponseBytes: 1000, settleMs: 350 })).rejects.toThrow("navigation timeout");
    expect(page.close).toHaveBeenCalled();
    expect(context.close).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it("settles after DOM stability and network quiet", async () => {
    const page = { evaluate: vi.fn().mockResolvedValueOnce("1:2:3").mockResolvedValue("1:2:3") } as never;
    await expect(waitForDomStability(page, 400, undefined, () => true)).resolves.toMatchObject({ completed: true });
  });

  it("reaches the bounded deadline when the DOM keeps changing", async () => {
    const page = { evaluate: vi.fn().mockResolvedValue("1:2:3") } as never;
    let ticks = 0;
    await expect(waitForDomStability(page, 5, () => ticks++ * 10, () => false)).resolves.toEqual({ completed: false, deadlineReached: true });
  });
});
