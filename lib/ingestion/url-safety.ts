import { lookup } from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";

const blockedHostnames = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
]);
const DNS_TIMEOUT_MS = 5_000;

export class DnsResolutionError extends Error {
  constructor(message = "Website DNS resolution failed") {
    super(message);
    this.name = "DnsResolutionError";
  }
}

export function isPublicAddress(address: string): boolean {
  try {
    // process() converts IPv4-mapped IPv6 to IPv4 before applying the
    // maintained IANA special-range table shipped by ipaddr.js.
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}

function dnsLookup(hostname: string, signal?: AbortSignal, timeoutMs = DNS_TIMEOUT_MS) {
  return new Promise<Array<{ address: string; family: number }>>((resolve, reject) => {
    if (signal?.aborted) return reject(new DnsResolutionError("DNS resolution interrupted"));
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(new DnsResolutionError("DNS resolution interrupted")));
    const timer = setTimeout(() => finish(() => reject(new DnsResolutionError("Website DNS resolution timed out"))), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    void lookup(hostname, { all: true, verbatim: true }).then(
      (addresses) => finish(() => resolve(addresses)),
      () => finish(() => reject(new DnsResolutionError())),
    );
  });
}

export type ResolveSafeUrlOptions = { signal?: AbortSignal; dnsTimeoutMs?: number };

export async function resolveSafeUrl(
  input: string,
  expectedOrigin?: string,
  options: ResolveSafeUrlOptions = {},
): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Invalid website URL");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Only public HTTP(S) URLs are allowed");
  if (url.port && !["80", "443"].includes(url.port))
    throw new Error("Non-standard ports are not allowed");
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const addressLiteral = hostname.replace(/^\[|\]$/g, "");
  if (
    blockedHostnames.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  )
    throw new Error("Private or internal hostnames are not allowed");

  const family = net.isIP(addressLiteral);
  const addresses = family
    ? [{ address: addressLiteral, family }]
    : await dnsLookup(hostname, options.signal, options.dnsTimeoutMs ?? DNS_TIMEOUT_MS);
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address)))
    throw new Error("Private, special-use, or non-public network addresses are not allowed");
  if (expectedOrigin && url.origin !== expectedOrigin)
    throw new Error("Cross-domain crawl target rejected");
  url.hash = "";
  return { url, address: ipaddr.process(addresses[0].address).toString() };
}

export async function assertSafeUrl(
  input: string,
  expectedOrigin?: string,
): Promise<URL> {
  return (await resolveSafeUrl(input, expectedOrigin)).url;
}

export function sameOrigin(url: URL, origin: string): boolean {
  return url.origin === origin;
}
