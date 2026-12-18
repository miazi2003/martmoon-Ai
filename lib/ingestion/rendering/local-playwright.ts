import { resolveSafeUrl } from "../url-safety";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import type { BrowserRenderer, BrowserRenderRequest, BrowserRenderResult } from "./interface";

const UNSUPPORTED_PROTOCOLS = new Set(["file:", "data:", "javascript:", "ws:", "wss:"]);

type SettleResult = { completed: boolean; deadlineReached: boolean };

export async function waitForDomStability(page: Page, settleMs: number, now = () => Date.now(), isNetworkQuiet = () => true): Promise<SettleResult> {
  const started = now();
  const deadline = started + settleMs;
  const minimumObservationMs = Math.min(300, settleMs);
  let previous = "";
  let stableSamples = 0;

  while (now() < deadline) {
    const signature = await page.evaluate(() => {
      const root = document.documentElement;
      return `${root?.childElementCount ?? 0}:${root?.innerText?.length ?? 0}:${root?.outerHTML.length ?? 0}`;
    });
    if (signature === previous) stableSamples += 1;
    else stableSamples = 0;
    previous = signature;
    if (stableSamples >= 2 && now() - started >= minimumObservationMs && isNetworkQuiet()) return { completed: true, deadlineReached: false };
    await new Promise((resolve) => setTimeout(resolve, Math.min(100, Math.max(1, deadline - now()))));
  }
  return { completed: false, deadlineReached: true };
}

export class LocalPlaywrightRenderer implements BrowserRenderer {
  async render(request: BrowserRenderRequest): Promise<BrowserRenderResult> {
    if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1")
      throw new Error("Local Playwright rendering is disabled in production");
    const initial = await resolveSafeUrl(request.url, request.origin);
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    const startedAt = Date.now();
    try {
      const playwright = await import("playwright");
      browser = await playwright.chromium.launch({ headless: true });
      context = await browser.newContext({
        serviceWorkers: "block",
        javaScriptEnabled: true,
      });
      context.setDefaultTimeout(request.timeoutMs);
      context.setDefaultNavigationTimeout(request.timeoutMs);
      await context.route("**/*", async (route: Route) => {
        const target = route.request().url();
        try {
          const parsed = new URL(target);
          if (UNSUPPORTED_PROTOCOLS.has(parsed.protocol) || parsed.origin !== request.origin)
            return route.abort("blockedbyclient");
          await resolveSafeUrl(target, request.origin);
          return route.continue();
        } catch {
          return route.abort("blockedbyclient");
        }
      });
      page = await context.newPage();
      let activeRequests = 0;
      page.on("request", (request) => {
        if (request.isNavigationRequest() || request.resourceType() === "fetch" || request.resourceType() === "xhr") activeRequests += 1;
      });
      const requestFinished = (request: { isNavigationRequest(): boolean; resourceType(): string }) => {
        if (request.isNavigationRequest() || request.resourceType() === "fetch" || request.resourceType() === "xhr") activeRequests = Math.max(0, activeRequests - 1);
      };
      page.on("requestfinished", requestFinished);
      page.on("requestfailed", requestFinished);
      await page.goto(initial.url.toString(), { waitUntil: "domcontentloaded", timeout: request.timeoutMs });
      const settle = await waitForDomStability(page, Math.min(request.settleMs, request.timeoutMs), () => Date.now(), () => activeRequests === 0);
      const html = await page.content();
      if (Buffer.byteLength(html, "utf8") > request.maxResponseBytes)
        throw new Error("Rendered page is too large");
      return {
        url: page.url(),
        html,
        diagnostics: {
          navigationSucceeded: true,
          settleCompleted: settle.completed,
          settleDeadlineReached: settle.deadlineReached,
          elapsedMs: Math.max(0, Date.now() - startedAt),
          renderedHtmlBytes: Buffer.byteLength(html, "utf8"),
        },
      };
    } finally {
      if (page) await Promise.resolve(page.close()).catch(() => undefined);
      if (context) await Promise.resolve(context.close()).catch(() => undefined);
      if (browser) await Promise.resolve(browser.close()).catch(() => undefined);
    }
  }
}
