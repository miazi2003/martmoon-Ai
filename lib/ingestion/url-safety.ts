import dns from "node:dns/promises";
import net from "node:net";

const blockedHostnames = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
]);

function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    );
  }
  const normalized = address.toLowerCase();
  return (
    normalized === "::1" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:") ||
    normalized === "::"
  );
}

export async function resolveSafeUrl(
  input: string,
  expectedOrigin?: string,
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
  if (
    blockedHostnames.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  )
    throw new Error("Private or internal hostnames are not allowed");
  const addresses = await dns.lookup(hostname, { all: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) => isPrivateIp(address))
  )
    throw new Error("Private or internal network addresses are not allowed");
  if (expectedOrigin && url.origin !== expectedOrigin)
    throw new Error("Cross-domain crawl target rejected");
  url.hash = "";
  return { url, address: addresses[0].address };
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
