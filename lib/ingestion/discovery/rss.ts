import * as cheerio from "cheerio";
import { fetchSafe, WorkInterruptionError, type FetchSafeOptions } from "../fetch-safe";
import { normalizeUrl } from "./links";

export async function discoverFeedUrls(feedUrls: string[], origin: string, maxItems: number, options: FetchSafeOptions = {}) {
  const urls = new Set<string>();
  const errors: string[] = [];
  for (const feed of feedUrls.slice(0, 10)) {
    try {
      const { body } = await fetchSafe(feed, origin, options);
      const $ = cheerio.load(body, { xmlMode: true });
      $("item link, entry link").each((_, el) => {
        const value = ($(el).attr("href") || $(el).text()).trim();
        const normalized = normalizeUrl(value, origin);
        if (normalized && new URL(normalized).origin === origin && urls.size < maxItems) urls.add(normalized);
      });
    } catch (error) {
      if (error instanceof WorkInterruptionError) throw error;
      errors.push(error instanceof Error ? error.message.slice(0, 120) : "Feed fetch failed");
    }
  }
  return { urls: [...urls], errors };
}
