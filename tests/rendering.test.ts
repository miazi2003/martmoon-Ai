import { afterEach, describe, expect, it, vi } from "vitest";

const { launch, resolveSafeUrl } = vi.hoisted(() => ({
  launch: vi.fn(),
  resolveSafeUrl: vi.fn(),
}));
vi.mock("playwright", () => ({ chromium: { launch } }));
vi.mock("../lib/ingestion/url-safety", () => ({ resolveSafeUrl }));

import { getRenderingConfig } from "../lib/ingestion/rendering/config";
import { LocalPlaywrightRenderer, waitForDomStability } from "../lib/ingestion/rendering/local-playwright";

describe("rendering configuration", () => {
  afterEach(() => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    delete process.env.INGESTION_RENDERING_MODE;
    delete process.env.INGESTION_RENDERING_ENDPOINT;
  });

  it("is disabled by default", () => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    expect(getRenderingConfig()).toMatchObject({ enabled: false, mode: "local", timeoutMs: 15000, settleMs: 1500 });
  });

  it("supports opt-in remote configuration without inventing an endpoint", () => {
    process.env.INGESTION_RENDERING_ENABLED = "true";
    process.env.INGESTION_RENDERING_MODE = "remote";
    expect(getRenderingConfig()).toMatchObject({ enabled: true, mode: "remote", endpoint: undefined });
  });
});

describe("local renderer safety and cleanup", () => {
  afterEach(() => {
    launch.mockReset();
    resolveSafeUrl.mockReset();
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
