import * as cheerio from "cheerio";
import { fetchSafe } from "../fetch-safe";
import { normalizeUrl } from "./links";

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
      const $ = cheerio.load(result.body, { xmlMode: true });
      const children = $("sitemap loc").map((_, el) => $(el).text().trim()).get();
      if (children.length) for (const child of children) queue.push({ url: child, depth: current.depth + 1 });
      else $("url loc").each((_, el) => { const page = normalizeUrl($(el).text().trim(), origin); if (page && urls.size < limits.maxUrls) urls.add(page); });
    } catch (error) { errors.push(error instanceof Error ? error.message.slice(0, 120) : "Sitemap fetch failed"); }
  }
  return { urls: [...urls], errors };
}
