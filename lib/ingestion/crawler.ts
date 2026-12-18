import * as cheerio from "cheerio";
import { fetchSafe } from "./fetch-safe";
import { assertSafeUrl } from "./url-safety";
import { extractHtmlContent } from "./extraction/html";
import { hasMeaningfulContent } from "./extraction/quality";
import { getCrawlConfig } from "./crawl-config";
import { discoverSameOriginLinks, normalizeUrl } from "./discovery/links";
import { CrawlQueue } from "./discovery/queue";
import { discoverSitemapUrls } from "./discovery/sitemap";
import { discoverFeedUrls } from "./discovery/rss";
import { allowsByRobots, readRobots } from "./robots";
import { getRenderingConfig } from "./rendering/config";
import { LocalPlaywrightRenderer } from "./rendering/local-playwright";
import { ServerlessPlaywrightRenderer } from "./rendering/serverless-playwright";
import { BrowserRenderError } from "./rendering/playwright-renderer";
import type { BrowserRenderer } from "./rendering/interface";

export type CrawledPage = { url: string; title?: string; text: string; metadata: Record<string, unknown> };

export async function crawlWebsite(input: string): Promise<CrawledPage[]> {
  const config = getCrawlConfig();
  const rendering = getRenderingConfig();
  const root = await assertSafeUrl(input);
  const origin = root.origin;
  const robots = await readRobots(origin);
  const sitemap = await discoverSitemapUrls([`${origin}/sitemap.xml`, ...robots.sitemaps], origin, { maxUrls: config.maxSitemapUrls, maxDepth: config.maxSitemapDepth });
  const queue = new CrawlQueue();
  const accounting = { discovered: 0, queued: 0, fetched: 0, extracted: 0, rejected: { normalization: 0, duplicateOrDepth: 0, robots: 0, quality: 0, fetchOrExtraction: 0 } };
  const add = (url: string, depth: number) => {
    accounting.discovered++;
    const normalized = normalizeUrl(url, origin, config.maxQueryParameters);
    if (!normalized) { accounting.rejected.normalization++; return; }
    const before = queue.length;
    queue.add(normalized, depth, config.maxDepth);
    if (queue.length > before) accounting.queued++;
    else accounting.rejected.duplicateOrDepth++;
  };
  add(root.toString(), 0);
  for (const url of sitemap.urls) add(url, 0);
  const pages: CrawledPage[] = [];
  let renderer: BrowserRenderer | undefined;
  if (rendering.enabled) {
    try {
      renderer = rendering.mode === "serverless" ? new ServerlessPlaywrightRenderer() : new LocalPlaywrightRenderer();
    } catch {
      console.warn(JSON.stringify({ event: "ingestion_rendering_fallback", reason: "renderer_initialization_failed" }));
    }
  }
  let renderedPages = 0;
  try {
   while (queue.length && pages.length < config.maxPages) {
    const item = queue.take()!;
    const url = await assertSafeUrl(item.url, origin);
    const pageRobots = await readRobots(origin, url.pathname);
    if (!pageRobots.allowed) { accounting.rejected.robots++; continue; }
    try {
      const { body } = await fetchSafe(url.toString(), origin);
      accounting.fetched++;
      let extracted = extractHtmlContent(body, url.toString());
      if (!hasMeaningfulContent(extracted.text, config.minContentCharacters) && renderer && renderedPages < rendering.maxPages) {
        try {
          const rendered = await renderer.render({
            url: url.toString(), origin, timeoutMs: rendering.timeoutMs,
            maxResponseBytes: rendering.maxResponseBytes, maxRequests: rendering.maxRequests,
            maxTotalResponseBytes: rendering.maxTotalResponseBytes, settleMs: rendering.settleMs,
            allowUrl: (target) => allowsByRobots(pageRobots.rules, `${target.pathname}${target.search}`),
          });
          renderedPages++;
          extracted = extractHtmlContent(rendered.html, rendered.url);
          if (!hasMeaningfulContent(extracted.text, config.minContentCharacters))
            throw new BrowserRenderError("Browser finished without rendering crawlable content");
          console.warn(JSON.stringify({
            event: "ingestion_rendering_diagnostics",
            attempted: true,
            navigationSucceeded: rendered.diagnostics?.navigationSucceeded ?? true,
            settleCompleted: rendered.diagnostics?.settleCompleted ?? false,
            settleDeadlineReached: rendered.diagnostics?.settleDeadlineReached ?? false,
            elapsedMs: rendered.diagnostics?.elapsedMs,
            renderedHtmlBytes: rendered.diagnostics?.renderedHtmlBytes ?? Buffer.byteLength(rendered.html, "utf8"),
            extractedTextLength: extracted.text.length,
            contentQuality: extracted.quality,
          }));
        } catch (error) {
          throw error;
        }
      }
      if (hasMeaningfulContent(extracted.text, config.minContentCharacters)) {
        accounting.extracted++;
        pages.push({ url: url.toString(), title: extracted.title, text: extracted.text, metadata: { ...extracted.metadata, headings: extracted.headings, quality: extracted.quality } });
      } else accounting.rejected.quality++;
      for (const link of discoverSameOriginLinks(body, url.toString(), origin, config.maxQueryParameters)) add(link, item.depth + 1);
      const $ = cheerio.load(body);
      const feedLinks = $("link[rel='alternate']").map((_, el) => $(el).attr("href") || "").get().filter(Boolean).map((href) => new URL(href, url).toString());
      const feeds = await discoverFeedUrls(feedLinks, origin, config.maxFeedItems);
      for (const feedUrl of feeds.urls) add(feedUrl, item.depth + 1);
    } catch (error) {
      if (error instanceof BrowserRenderError) throw error;
      accounting.rejected.fetchOrExtraction++;
      // Individual page failures do not abort the crawl.
    }
    if (config.delayMs) await new Promise((resolve) => setTimeout(resolve, config.delayMs));
  }
  } finally {
    console.info(JSON.stringify({ event: "crawl_discovery_summary", ...accounting, remainingQueued: queue.length, config }));
    await renderer?.close?.();
  }
  return pages;
}
