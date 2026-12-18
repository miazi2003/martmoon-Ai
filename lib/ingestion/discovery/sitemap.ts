import * as cheerio from "cheerio";
import { fetchSafe } from "../fetch-safe";
import { normalizeUrl } from "./links";

export function parseSitemapBody(body: string, origin: string, maxUrls: number) {
  const $ = cheerio.load(body, { xmlMode: true });
  const children = $("sitemap loc").map((_, el) => $(el).text().trim()).get()
    .map((url) => normalizeUrl(url, origin, 0)).filter((url): url is string => Boolean(url)).slice(0, maxUrls);
  const urls = $("url loc").map((_, el) => normalizeUrl($(el).text().trim(), origin)).get()
    .filter((url): url is string => Boolean(url)).slice(0, maxUrls);
  return children.length ? { kind: "index" as const, urls: children } : { kind: "urlset" as const, urls };
}

export async function discoverSitemapUrls(candidates: string[], origin: string, limits: { maxUrls: number; maxDepth: number }) {
  const urls = new Set<string>();
  const errors: string[] = [];
  const queue = candidates.map((url) => ({ url, depth: 0 }));
  const visited = new Set<string>();
  while (queue.length && urls.size < limits.maxUrls) {
    const current = queue.shift()!;
    const normalized = normalizeUrl(current.url, origin, 0);
    if (!normalized || visited.has(normalized) || current.depth > limits.maxDepth) continue;
    visited.add(normalized);
    try {
      const result = await fetchSafe(normalized, origin);
      const parsed = parseSitemapBody(result.body, origin, limits.maxUrls - urls.size);
      if (parsed.kind === "index") for (const child of parsed.urls) queue.push({ url: child, depth: current.depth + 1 });
      else for (const page of parsed.urls) if (urls.size < limits.maxUrls) urls.add(page);
    } catch (error) { errors.push(error instanceof Error ? error.message.slice(0, 120) : "Sitemap fetch failed"); }
  }
  return { urls: [...urls], errors };
}
