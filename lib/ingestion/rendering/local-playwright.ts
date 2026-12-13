import { resolveSafeUrl } from "../url-safety";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import type { BrowserRenderer, BrowserRenderRequest, BrowserRenderResult } from "./interface";

const UNSUPPORTED_PROTOCOLS = new Set(["file:", "data:", "javascript:", "ws:", "wss:"]);

export class LocalPlaywrightRenderer implements BrowserRenderer {
  async render(request: BrowserRenderRequest): Promise<BrowserRenderResult> {
    const initial = await resolveSafeUrl(request.url, request.origin);
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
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
      await page.goto(initial.url.toString(), { waitUntil: "domcontentloaded", timeout: request.timeoutMs });
      const html = await page.content();
      if (Buffer.byteLength(html, "utf8") > request.maxResponseBytes)
        throw new Error("Rendered page is too large");
      return { url: page.url(), html };
    } finally {
      if (page) await Promise.resolve(page.close()).catch(() => undefined);
      if (context) await Promise.resolve(context.close()).catch(() => undefined);
      if (browser) await Promise.resolve(browser.close()).catch(() => undefined);
    }
  }
}
