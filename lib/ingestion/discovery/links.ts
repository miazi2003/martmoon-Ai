export function normalizeUrl(input: string, origin?: string, maxQueryParameters = 4): string | null {
  try {
    const url = new URL(input, origin);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (origin && url.origin !== origin) return null;
    url.hash = "";
    const entries = [...url.searchParams.entries()];
    if (entries.length > maxQueryParameters) return null;
    const sorted = entries.sort(([a], [b]) => a.localeCompare(b));
    url.search = "";
    for (const [key, value] of sorted) url.searchParams.append(key, value);
    return url.toString();
  } catch {
    return null;
  }
}

export function discoverSameOriginLinks(
  html: string,
  pageUrl: string,
  origin: string,
  maxQueryParameters = 4,
): string[] {
  const links = new Set<string>();
  const pattern = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
  for (const match of html.matchAll(pattern)) {
    let resolved: string;
    try { resolved = new URL(match[1], pageUrl).toString(); } catch { continue; }
    const normalized = normalizeUrl(resolved, origin, maxQueryParameters);
    if (normalized && new URL(normalized).origin === origin) links.add(normalized);
  }
  return [...links];
}
