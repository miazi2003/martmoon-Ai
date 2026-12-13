import * as cheerio from "cheerio";
import { fetchSafe } from "./fetch-safe";
import { allowsByRobots } from "./robots";
import { assertSafeUrl, sameOrigin } from "./url-safety";
import { extractContent } from "./content";

export type CrawledPage = {
  url: string;
  title?: string;
  text: string;
  metadata: Record<string, string>;
};

const MAX_PAGES = 20;
const DELAY_MS = 250;

async function sitemapUrls(origin: string): Promise<string[]> {
  try {
    const { body } = await fetchSafe(`${origin}/sitemap.xml`, origin);
    const $ = cheerio.load(body, { xmlMode: true });
    return $("url loc")
      .map((_, el) => $(el).text().trim())
      .get();
  } catch {
    return [];
  }
}

export async function crawlWebsite(input: string): Promise<CrawledPage[]> {
  const root = await assertSafeUrl(input);
  const origin = root.origin;
  const discovered = [root.toString(), ...(await sitemapUrls(origin))];
  const queue = [...new Set(discovered)];
  const seen = new Set<string>();
  const pages: CrawledPage[] = [];
  while (queue.length && pages.length < MAX_PAGES) {
    const candidate = queue.shift()!;
    let url: URL;
    try {
      url = await assertSafeUrl(candidate, origin);
    } catch {
      continue;
    }
    const key = url.toString();
    if (seen.has(key) || !(await allowsByRobots(origin, url.pathname)))
      continue;
    seen.add(key);
    try {
      const { body } = await fetchSafe(key, origin);
      const extracted = extractContent(body);
      if (extracted.text.length >= 80) pages.push({ url: key, ...extracted });
      const $ = cheerio.load(body);
      $("a[href]").each((_, el) => {
        try {
          const link = new URL($(el).attr("href")!, key);
          if (
            sameOrigin(link, origin) &&
            ["http:", "https:"].includes(link.protocol)
          )
            queue.push(link.toString());
        } catch {}
      });
    } catch {
      /* failed pages do not abort the crawl */
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  }
  return pages;
}
