import { afterEach, describe, expect, it, vi } from "vitest";
import type { Browser, Route } from "playwright";

const fetchSafeMock = vi.hoisted(() => vi.fn());
vi.mock("../lib/ingestion/fetch-safe", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/ingestion/fetch-safe")>(),
  fetchSafe: fetchSafeMock,
}));

import { getRenderingConfig } from "../lib/ingestion/rendering/config";
import { BrowserRenderBlockedError, BrowserRenderError, SecurePlaywrightRenderer, secureChromiumArgs } from "../lib/ingestion/rendering/playwright-renderer";
import { waitForDomStability } from "../lib/ingestion/rendering/dom-stability";

const mutableEnv = process.env as Record<string, string | undefined>;
const envKeys = ["NODE_ENV", "VERCEL", "VERCEL_ENV", "INGESTION_RENDERING_ENABLED", "INGESTION_RENDERING_MODE"];
const originalEnvironment = Object.fromEntries(envKeys.map((key) => [key, mutableEnv[key]]));

function request(overrides: Record<string, unknown> = {}) {
  return {
    url: "https://render.test/",
    origin: "https://render.test",
    timeoutMs: 2_000,
    maxResponseBytes: 2_000_000,
    maxRequests: 8,
    maxTotalResponseBytes: 8_000_000,
    settleMs: 1,
    allowUrl: () => true,
    ...overrides,
  };
}

function fakeRoute(url: string, options: { main?: boolean; type?: string } = {}) {
  const fulfilled = vi.fn().mockResolvedValue(undefined);
  const aborted = vi.fn().mockResolvedValue(undefined);
  const browserRequest = {
    url: () => url,
    isNavigationRequest: () => options.main ?? false,
    frame: () => ({ parentFrame: () => null }),
    resourceType: () => options.type ?? "document",
    method: () => "GET",
  };
  return { value: { request: () => browserRequest, fulfill: fulfilled, abort: aborted } as unknown as Route, fulfilled, aborted };
}

function fakeBrowser(options: { html?: string; navigationError?: Error } = {}) {
  let handler: ((route: Route) => Promise<void>) | undefined;
  let navigationRoute: ReturnType<typeof fakeRoute> | undefined;
  let currentUrl = "https://render.test/";
  const socketClose = vi.fn().mockResolvedValue(undefined);
  const page = {
    setDefaultTimeout: vi.fn(),
    setDefaultNavigationTimeout: vi.fn(),
    goto: vi.fn(async (url: string) => {
      currentUrl = url;
      if (options.navigationError) throw options.navigationError;
      if (handler) {
        navigationRoute = fakeRoute(url, { main: true });
        await handler(navigationRoute.value);
        if (!navigationRoute.fulfilled.mock.calls.length) throw new Error("navigation was not fulfilled");
      }
    }),
    evaluate: vi.fn().mockResolvedValue("1:40:100"),
    content: vi.fn().mockResolvedValue(options.html ?? "<html><body><main>Rendered CSR text</main></body></html>"),
    url: () => currentUrl,
  };
  const context = {
    newPage: vi.fn().mockResolvedValue(page),
    route: vi.fn(async (_pattern: string, callback: (route: Route) => Promise<void>) => { handler = callback; }),
    routeWebSocket: vi.fn(async (_pattern: string, callback: (socket: { close: typeof socketClose }) => Promise<void>) => { await callback({ close: socketClose }); }),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const browser = {
    newContext: vi.fn().mockResolvedValue(context),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return { browser, context, page, socketClose, routeHandler: () => handler, navigationRoute: () => navigationRoute };
}

describe("rendering configuration", () => {
  afterEach(() => {
    for (const key of envKeys) {
      if (originalEnvironment[key] === undefined) delete mutableEnv[key];
      else mutableEnv[key] = originalEnvironment[key];
    }
  });

  it("leaves browser rendering off by default outside Vercel", () => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    delete process.env.VERCEL;
    expect(getRenderingConfig()).toMatchObject({ enabled: false, mode: "local", timeoutMs: 15_000, settleMs: 1_500 });
  });

  it("selects bundled Chromium automatically on Vercel production", () => {
    delete process.env.INGESTION_RENDERING_ENABLED;
    process.env.VERCEL = "1";
    mutableEnv.NODE_ENV = "production";
    expect(getRenderingConfig()).toMatchObject({ enabled: true, mode: "serverless" });
  });

  it("allows the secure local Playwright renderer during development", () => {
    mutableEnv.NODE_ENV = "development";
    delete process.env.VERCEL;
    process.env.INGESTION_RENDERING_ENABLED = "true";
    expect(getRenderingConfig()).toMatchObject({ enabled: true, mode: "local" });
  });

  it("allows an explicit production opt-out", () => {
    process.env.VERCEL = "1";
    process.env.INGESTION_RENDERING_ENABLED = "false";
    expect(getRenderingConfig().enabled).toBe(false);
  });
});

describe("secure browser renderer", () => {
  afterEach(() => fetchSafeMock.mockReset());

  it("renders HTML through the same pinned safe-fetch path and blocks WebSockets", async () => {
    fetchSafeMock.mockResolvedValue({
      url: new URL("https://render.test/"), response: new Response("CSR root", { headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'", "set-cookie": "session=secret" } }),
      body: "CSR root", bodyBytes: Buffer.from("CSR root"),
    });
    const fixture = fakeBrowser();
    const renderer = new SecurePlaywrightRenderer(false, async () => fixture.browser as unknown as Browser);
    const result = await renderer.render(request());
    expect(result.html).toContain("Rendered CSR text");
    expect(fetchSafeMock).toHaveBeenCalledWith("https://render.test/", "https://render.test", expect.objectContaining({
      maxResponseBytes: 2_000_000,
      allowUrl: expect.any(Function),
    }));
    expect(fixture.navigationRoute()?.fulfilled).toHaveBeenCalledWith(expect.objectContaining({
      headers: expect.objectContaining({ "content-type": "text/html", "content-security-policy": "default-src 'self'" }),
    }));
    expect(JSON.stringify(fixture.navigationRoute()?.fulfilled.mock.calls)).not.toContain("set-cookie");
    expect(fixture.context.route).toHaveBeenCalledWith("**/*", expect.any(Function));
    expect(fixture.socketClose).toHaveBeenCalledWith({ code: 1008, reason: expect.any(String) });
    expect(fixture.browser.close).toHaveBeenCalledOnce();
  });

  it("keeps browser same-origin protections enabled with the serverless Chromium defaults", () => {
    const args = secureChromiumArgs([
      "--no-sandbox",
      "--disable-web-security",
      "--allow-running-insecure-content",
      "--disable-site-isolation-trials",
      "--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process",
    ]);
    expect(args).toContain("--no-sandbox");
    expect(args).toContain("--host-resolver-rules=MAP * ~NOTFOUND");
    expect(args.some((argument) => /disable-web-security|allow-running-insecure-content|disable-site-isolation-trials|IsolateOrigins|site-per-process/.test(argument))).toBe(false);
  });

  it("rejects cross-origin navigation without making a network request", async () => {
    const fixture = fakeBrowser();
    fixture.page.goto.mockImplementationOnce(async () => {
      const route = fakeRoute("http://169.254.169.254/latest/meta-data/", { main: true });
      await fixture.routeHandler()?.(route.value);
    });
    const renderer = new SecurePlaywrightRenderer(false, async () => fixture.browser as unknown as Browser);
    await expect(renderer.render(request())).rejects.toBeInstanceOf(BrowserRenderBlockedError);
    expect(fetchSafeMock).not.toHaveBeenCalled();
  });

  it("rejects a same-origin navigation that is disallowed by robots", async () => {
    const fixture = fakeBrowser();
    fixture.page.goto.mockImplementationOnce(async (url) => {
      const route = fakeRoute(url, { main: true });
      await fixture.routeHandler()?.(route.value);
    });
    const renderer = new SecurePlaywrightRenderer(false, async () => fixture.browser as unknown as Browser);
    await expect(renderer.render(request({ allowUrl: () => false }))).rejects.toBeInstanceOf(BrowserRenderBlockedError);
    expect(fetchSafeMock).not.toHaveBeenCalled();
  });

  it("classifies browser launch and navigation failures for durable retry", async () => {
    const renderer = new SecurePlaywrightRenderer(false, async () => { throw new Error("browser unavailable"); });
    await expect(renderer.render(request())).rejects.toBeInstanceOf(BrowserRenderError);
  });

  it("settles after DOM stability and reaches the bounded deadline for a changing DOM", async () => {
    const page = { evaluate: async () => "1:10:20" } as never;
    await expect(waitForDomStability(page, 400, undefined, () => true)).resolves.toMatchObject({ completed: true });
    let ticks = 0;
    await expect(waitForDomStability(page, 5, () => ticks++ * 10, () => false)).resolves.toEqual({ completed: false, deadlineReached: true });
  });
});
