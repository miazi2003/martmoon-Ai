import http from "node:http";
import https from "node:https";
import net from "node:net";
import { DnsResolutionError, resolveSafeUrl } from "./url-safety";

const MAX_RESPONSE_BYTES = 2_000_000;
export const SAFE_FETCH_TIMEOUT_MS = 12_000;

export class WorkInterruptionError extends Error {
  constructor(message = "Ingestion work interrupted at its execution boundary") {
    super(message);
    this.name = "WorkInterruptionError";
  }
}
export class SafeFetchError extends Error {
  constructor(message: string, readonly status?: number, options?: ErrorOptions) {
    super(message, options);
    this.name = "SafeFetchError";
  }
}

export type FetchSafeOptions = {
  signal?: AbortSignal;
  deadlineAt?: number;
  timeoutMs?: number;
  maxResponseBytes?: number;
  allowUrl?: (url: URL) => boolean;
};

export async function fetchSafe(
  input: string,
  origin?: string,
  options: FetchSafeOptions = {},
): Promise<{ url: URL; response: Response; body: string; bodyBytes: Buffer }> {
  if (options.signal?.aborted) throw new WorkInterruptionError();
  const now = Date.now();
  const deadlineRemaining = options.deadlineAt === undefined ? Number.POSITIVE_INFINITY : options.deadlineAt - now;
  if (deadlineRemaining <= 0) throw new WorkInterruptionError("Ingestion work deadline reached");
  const timeoutMs = Math.max(1, Math.floor(Math.min(options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS, deadlineRemaining)));
  const timeoutIsDeadline = options.deadlineAt !== undefined && deadlineRemaining <= (options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS);
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let target = new URL(input);
    const allowedOrigin = origin ?? target.origin;
    for (let redirect = 0; redirect < 4; redirect++) {
      if (controller.signal.aborted) throw new WorkInterruptionError();
      if (options.allowUrl && !options.allowUrl(target))
        throw new SafeFetchError("Website returned HTTP 403 (blocked by robots.txt)", 403);
      const resolved = await resolveSafeUrl(target.toString(), allowedOrigin, {
        signal: controller.signal,
        dnsTimeoutMs: Math.min(5_000, timeoutMs),
      });
      if (options.allowUrl && !options.allowUrl(resolved.url))
        throw new SafeFetchError("Website returned HTTP 403 (blocked by robots.txt)", 403);
      const raw = await requestPinned(resolved.url, resolved.address, controller.signal, options.maxResponseBytes ?? MAX_RESPONSE_BYTES);
      const response = new Response(new Uint8Array(raw.bodyBytes), { status: raw.status, headers: raw.headers });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw new SafeFetchError("Unsafe redirect without a location", response.status);
        try {
          target = new URL(location, resolved.url);
        } catch (cause) {
          throw new SafeFetchError("Invalid redirect URL", response.status, { cause });
        }
        continue;
      }
      if (!response.ok) throw new SafeFetchError(`Website returned HTTP ${response.status}`, response.status);
      return { url: resolved.url, response, body: raw.bodyBytes.toString("utf8"), bodyBytes: raw.bodyBytes };
    }
    throw new SafeFetchError("Too many redirects");
  } catch (error) {
    if (options.signal?.aborted) throw new WorkInterruptionError();
    if (timedOut && timeoutIsDeadline) throw new WorkInterruptionError("Ingestion work deadline reached");
    if (error instanceof SafeFetchError) throw error;
    if (error instanceof DnsResolutionError)
      throw new SafeFetchError(error.message, undefined, { cause: error });
    if (timedOut) throw new SafeFetchError("Website request timed out", undefined, { cause: error });
    throw new SafeFetchError("Website request failed", undefined, { cause: error });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

function requestPinned(
  url: URL,
  address: string,
  signal: AbortSignal,
  maxResponseBytes: number,
): Promise<{ status: number; headers: Record<string, string>; bodyBytes: Buffer }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new WorkInterruptionError());
    const transport = url.protocol === "https:" ? https : http;
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: address,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { Host: url.host, "User-Agent": "WebAgentSaaSCrawler/1.0" },
        ...(net.isIP(hostname) === 0 ? { servername: hostname } : {}),
        lookup: (_hostname, _options, callback) =>
          callback(null, address, address.includes(":") ? 6 : 4),
      },
      (response) => {
        response.on("error", (error) => { cleanup(); reject(error); });
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= maxResponseBytes) chunks.push(chunk);
          else request.destroy(new SafeFetchError("Website response is too large"));
        });
        response.on("end", () => {
          cleanup();
          resolve({
            status: response.statusCode ?? 0,
            headers: Object.fromEntries(Object.entries(response.headers).map(([key, value]) => [
              key, Array.isArray(value) ? value.join(",") : (value ?? ""),
            ])),
            bodyBytes: Buffer.concat(chunks),
          });
        });
      },
    );
    const onAbort = () => request.destroy(new Error("Website request aborted"));
    function cleanup() { signal.removeEventListener("abort", onAbort); }
    request.on("error", (error) => { cleanup(); reject(error); });
    signal.addEventListener("abort", onAbort, { once: true });
    request.end();
  });
}
