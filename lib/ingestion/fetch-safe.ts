import http from "node:http";
import https from "node:https";
import { resolveSafeUrl } from "./url-safety";

const MAX_RESPONSE_BYTES = 2_000_000;
const TIMEOUT_MS = 12_000;

export async function fetchSafe(
  input: string,
  origin?: string,
): Promise<{ url: URL; response: Response; body: string }> {
  let target = (await resolveSafeUrl(input, origin)).url;
  for (let redirect = 0; redirect < 4; redirect++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      const resolved = await resolveSafeUrl(target.toString(), origin);
      const raw = await requestPinned(
        resolved.url,
        resolved.address,
        controller.signal,
      );
      response = new Response(raw.body, {
        status: raw.status,
        headers: raw.headers,
      });
    } catch (error) {
      throw new Error(
        error instanceof Error && error.name === "AbortError"
          ? "Website request timed out"
          : "Website request failed",
      );
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Unsafe redirect without a location");
      target = (
        await resolveSafeUrl(
          new URL(location, target).toString(),
          origin ?? target.origin,
        )
      ).url;
      continue;
    }
    if (!response.ok)
      throw new Error(`Website returned HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_RESPONSE_BYTES)
      throw new Error("Website response is too large");
    const body = await response.text();
    if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES)
      throw new Error("Website response is too large");
    return { url: target, response, body };
  }
  throw new Error("Too many redirects");
}

function requestPinned(
  url: URL,
  address: string,
  signal: AbortSignal,
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: address,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { Host: url.host, "User-Agent": "WebAgentSaaSCrawler/1.0" },
        servername: url.hostname,
        lookup: (_hostname, _options, callback) =>
          callback(null, address, address.includes(":") ? 6 : 4),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_RESPONSE_BYTES) chunks.push(chunk);
          else request.destroy(new Error("Website response is too large"));
        });
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: Object.fromEntries(
              Object.entries(response.headers).map(([key, value]) => [
                key,
                Array.isArray(value) ? value.join(",") : (value ?? ""),
              ]),
            ),
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("error", reject);
    signal.addEventListener(
      "abort",
      () => request.destroy(new Error("Website request timed out")),
      { once: true },
    );
    request.end();
  });
}
