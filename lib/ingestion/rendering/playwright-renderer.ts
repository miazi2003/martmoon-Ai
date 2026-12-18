import type { Browser, BrowserContext, Page, Route } from "playwright";
import { fetchSafe, SafeFetchError, WorkInterruptionError } from "../fetch-safe";
import { waitForDomStability } from "./dom-stability";
import type { BrowserRenderer, BrowserRenderRequest, BrowserRenderResult } from "./interface";

const MAX_CONCURRENT_RESOURCES = 3;
const ALLOWED_RESOURCE_TYPES = new Set(["document", "script", "stylesheet", "xhr", "fetch"]);
const FORWARDED_RESPONSE_HEADERS = new Set([
  "content-type", "content-security-policy", "content-security-policy-report-only",
  "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy",
  "cross-origin-opener-policy", "cross-origin-embedder-policy", "cross-origin-resource-policy",
  "strict-transport-security",
]);
type BrowserLauncher = (timeoutMs: number) => Promise<Browser>;

export function secureChromiumArgs(serverlessArgs: string[] = []) {
  const unsafeArg = (argument: string) => argument === "--disable-web-security"
    || argument === "--allow-running-insecure-content"
    || argument === "--disable-site-isolation-trials"
    || (argument.startsWith("--disable-features=") && /(?:^|,)(?:IsolateOrigins|site-per-process)(?:,|$)/.test(argument.slice("--disable-features=".length)));
  return [...serverlessArgs.filter((argument) => !unsafeArg(argument)),
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--no-first-run", "--no-default-browser-check", "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-webrtc"];
}

export class BrowserRenderError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BrowserRenderError";
  }
}

export class BrowserRenderBlockedError extends BrowserRenderError {
  constructor(message: string) {
    super(message);
    this.name = "BrowserRenderBlockedError";
  }
}

class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  get idle() { return this.active === 0 && this.waiters.length === 0; }

  async use<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.active++;
    try {
      return await operation();
    } finally {
      this.active--;
      this.waiters.shift()?.();
    }
  }
}

function boundedTimeout(request: BrowserRenderRequest) {
  const remaining = request.deadlineAt === undefined ? request.timeoutMs : request.deadlineAt - Date.now();
  return Math.max(1, Math.min(request.timeoutMs, remaining));
}

async function routeRequest(
  route: Route,
  request: BrowserRenderRequest,
  limits: { semaphore: Semaphore; totalBytes: { value: number }; requests: { value: number }; failures: { main?: Error } },
) {
  const browserRequest = route.request();
  const isMainNavigation = browserRequest.isNavigationRequest() && browserRequest.frame().parentFrame() === null;
  const abort = async (error?: Error) => {
    if (isMainNavigation && error) limits.failures.main = error;
    await route.abort("blockedbyclient").catch(() => undefined);
    if (isMainNavigation && error) throw error;
  };

  let target: URL;
  try {
    target = new URL(browserRequest.url());
  } catch {
    await abort(new BrowserRenderBlockedError("Browser requested an invalid URL"));
    return;
  }
  if (!(["http:", "https:"].includes(target.protocol)) || target.origin !== request.origin) {
    await abort(new BrowserRenderBlockedError("Browser navigation left the permitted website origin"));
    return;
  }
  if (!request.allowUrl(target)) {
    await abort(new BrowserRenderBlockedError("Browser navigation was disallowed by robots.txt"));
    return;
  }
  if (!ALLOWED_RESOURCE_TYPES.has(browserRequest.resourceType()) || browserRequest.method() !== "GET") {
    await abort();
    return;
  }
  if (++limits.requests.value > request.maxRequests) {
    await abort(new BrowserRenderError("Browser render request limit reached"));
    return;
  }

  try {
    await limits.semaphore.use(async () => {
      if (request.signal?.aborted) throw new WorkInterruptionError();
      const timeoutMs = boundedTimeout(request);
      if (timeoutMs <= 0 || (request.deadlineAt !== undefined && Date.now() >= request.deadlineAt))
        throw new WorkInterruptionError("Browser render deadline reached");
      const fetched = await fetchSafe(target.toString(), request.origin, {
        signal: request.signal,
        deadlineAt: request.deadlineAt,
        timeoutMs,
        maxResponseBytes: Math.min(request.maxResponseBytes, request.maxTotalResponseBytes - limits.totalBytes.value),
        allowUrl: request.allowUrl,
      });
      limits.totalBytes.value += fetched.bodyBytes.byteLength;
      if (limits.totalBytes.value > request.maxTotalResponseBytes)
        throw new BrowserRenderError("Browser render total response limit reached");
      if (fetched.url.href !== target.href) {
        await route.fulfill({ status: 302, headers: { location: fetched.url.href } });
        return;
      }
      const responseHeaders = Object.fromEntries(
        [...fetched.response.headers.entries()].filter(([name]) => FORWARDED_RESPONSE_HEADERS.has(name.toLowerCase())),
      );
      await route.fulfill({
        status: fetched.response.status,
        headers: responseHeaders,
        body: fetched.bodyBytes,
      });
    });
  } catch (error) {
    if (isMainNavigation) {
      const mainError = error instanceof WorkInterruptionError
        ? error
        : error instanceof SafeFetchError && error.status === 403
        ? new BrowserRenderBlockedError("Browser navigation was disallowed by robots.txt")
        : error instanceof Error ? new BrowserRenderError("Browser could not load the website page", { cause: error }) : new BrowserRenderError("Browser could not load the website page");
      limits.failures.main = mainError;
    }
    await route.abort("failed").catch(() => undefined);
    if (isMainNavigation) throw limits.failures.main;
  }
}

export class SecurePlaywrightRenderer implements BrowserRenderer {
  constructor(private readonly serverless: boolean, private readonly browserLauncher?: BrowserLauncher) {}

  async render(request: BrowserRenderRequest): Promise<BrowserRenderResult> {
    const startedAt = Date.now();
    if (request.signal?.aborted) throw new WorkInterruptionError();
    const timeoutMs = boundedTimeout(request);
    if (timeoutMs <= 0) throw new WorkInterruptionError("Browser render deadline reached");
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(request.signal?.reason);
    request.signal?.addEventListener("abort", abortFromCaller, { once: true });
    let rendererTimedOut = false;
    const timeout = setTimeout(() => { rendererTimedOut = true; controller.abort(); }, timeoutMs);
    const boundedRequest: BrowserRenderRequest = { ...request, signal: controller.signal, deadlineAt: Math.min(request.deadlineAt ?? Number.POSITIVE_INFINITY, startedAt + timeoutMs) };
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let closeOnAbort: (() => void) | undefined;
    try {
      browser = await (this.browserLauncher?.(timeoutMs) ?? this.launchBrowser(timeoutMs));
      if (boundedRequest.signal?.aborted) throw new WorkInterruptionError("Browser render deadline reached");
      context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      const page: Page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);
      page.setDefaultNavigationTimeout(timeoutMs);
      const limits = {
        semaphore: new Semaphore(MAX_CONCURRENT_RESOURCES),
        totalBytes: { value: 0 },
        requests: { value: 0 },
        inflight: { value: 0 },
        failures: {} as { main?: Error },
      };
      await context.route("**/*", (route) => {
        limits.inflight.value++;
        return routeRequest(route, boundedRequest, limits).finally(() => { limits.inflight.value--; });
      });
      await context.routeWebSocket("**/*", async (socket) => socket.close({ code: 1008, reason: "WebSocket access is disabled for crawling" }));

      const abortBrowser = () => { void browser?.close().catch(() => undefined); };
      boundedRequest.signal?.addEventListener("abort", abortBrowser, { once: true });
      closeOnAbort = () => boundedRequest.signal?.removeEventListener("abort", abortBrowser);

      try {
        await page.goto(request.url, { waitUntil: "domcontentloaded", timeout: boundedTimeout(boundedRequest) });
      } catch (error) {
        if (limits.failures.main) throw limits.failures.main;
        throw new BrowserRenderError("Browser navigation failed", { cause: error });
      }
      if (limits.failures.main) throw limits.failures.main;
      const settle = await waitForDomStability(page, Math.min(request.settleMs, boundedTimeout(boundedRequest)), Date.now, () => limits.inflight.value === 0);
      if (boundedRequest.signal?.aborted || (boundedRequest.deadlineAt !== undefined && Date.now() >= boundedRequest.deadlineAt))
        throw new WorkInterruptionError("Browser render deadline reached");
      const html = await page.content();
      if (Buffer.byteLength(html, "utf8") > request.maxResponseBytes)
        throw new BrowserRenderError("Rendered HTML exceeded the configured response limit");
      return {
        url: page.url(),
        html,
        diagnostics: {
          navigationSucceeded: true,
          settleCompleted: settle.completed,
          settleDeadlineReached: settle.deadlineReached,
          elapsedMs: Date.now() - startedAt,
          renderedHtmlBytes: Buffer.byteLength(html, "utf8"),
        },
      };
    } catch (error) {
      if (request.signal?.aborted || (request.deadlineAt !== undefined && Date.now() >= request.deadlineAt))
        throw new WorkInterruptionError();
      if (rendererTimedOut) throw new BrowserRenderError("Browser render timed out", { cause: error });
      if (error instanceof BrowserRenderError) throw error;
      if (error instanceof WorkInterruptionError) throw new BrowserRenderError("Browser rendering was interrupted", { cause: error });
      throw new BrowserRenderError("Browser rendering failed", { cause: error });
    } finally {
      clearTimeout(timeout);
      closeOnAbort?.();
      request.signal?.removeEventListener("abort", abortFromCaller);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    }
  }

  private async launchBrowser(timeoutMs: number) {
    const { chromium } = await import("playwright");
    let serverlessArgs: string[] = [];
    let executablePath: string | undefined;
    if (this.serverless) {
      const serverlessChromium = (await import("@sparticuz/chromium")).default;
      executablePath = await serverlessChromium.executablePath();
      serverlessArgs = serverlessChromium.args;
    }
    return chromium.launch({ args: secureChromiumArgs(serverlessArgs), executablePath, headless: true, timeout: timeoutMs });
  }
}
