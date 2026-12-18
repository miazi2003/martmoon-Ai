import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchSafe } = vi.hoisted(() => ({ fetchSafe: vi.fn() }));
vi.mock("../lib/ingestion/fetch-safe", async (importOriginal) => ({ ...await importOriginal<typeof import("../lib/ingestion/fetch-safe")>(), fetchSafe }));

import { normalizeUrl } from "../lib/ingestion/discovery/links";
import { CrawlQueue } from "../lib/ingestion/discovery/queue";
import { extractHtmlContent } from "../lib/ingestion/extraction/html";
import { contentQuality, hasMeaningfulContent } from "../lib/ingestion/extraction/quality";
import { discoverSitemapUrls } from "../lib/ingestion/discovery/sitemap";
import { discoverFeedUrls } from "../lib/ingestion/discovery/rss";
import { readRobots } from "../lib/ingestion/robots";

describe("universal ingestion utilities", () => {
  beforeEach(() => fetchSafe.mockReset());

  it("normalizes URLs, removes fragments, and rejects query traps", () => {
    expect(normalizeUrl("https://example.com/a?b=2&a=1#section", "https://example.com", 2)).toBe("https://example.com/a?a=1&b=2");
    expect(normalizeUrl("https://other.example/a", "https://example.com")).toBeNull();
    expect(normalizeUrl("https://example.com/a?a=1&b=2&c=3", "https://example.com", 2)).toBeNull();
  });

  it("prevents duplicate queue entries and enforces depth", () => {
    const queue = new CrawlQueue();
    expect(queue.add("https://example.com/", 0, 1)).toBe(true);
    expect(queue.add("https://example.com/", 0, 1)).toBe(false);
    expect(queue.add("https://example.com/deep", 2, 1)).toBe(false);
    expect(queue.take()).toEqual({ url: "https://example.com/", depth: 0 });
  });

  it("extracts headings, metadata, Open Graph, Product, Article, feeds, and quality", () => {
    const page = extractHtmlContent(`
      <html><head><title>Product</title><meta name="description" content="Useful product">
      <meta property="og:title" content="Product card"><link rel="alternate" type="application/rss+xml" href="/feed.xml">
      <script type="application/ld+json">{"@type":"Product","name":"Book"}</script>
      <script type="application/ld+json">{"@type":"Article","headline":"News"}</script></head>
      <body><nav>Noise</nav><main><h1>Product</h1><h2>Details</h2><p>${"Meaningful website content ".repeat(10)}</p></main></body></html>
    `, "https://example.com/shop");
    expect(page.title).toBe("Product");
    expect(page.description).toBe("Useful product");
    expect(page.headings).toEqual(["Product", "Details"]);
    expect(page.text).not.toContain("Noise");
    expect(page.metadata.product).toHaveLength(1);
    expect(page.metadata.article).toHaveLength(1);
    expect(page.metadata.feeds).toEqual(["https://example.com/feed.xml"]);
    expect(contentQuality(page.text, page.headings)).toBeGreaterThan(0);
    expect(hasMeaningfulContent(page.text)).toBe(true);
  });

  it("ignores malformed JSON-LD", () => {
    const page = extractHtmlContent('<main><p>Useful content</p></main><script type="application/ld+json">{bad</script>');
    expect(page.metadata.jsonLd).toEqual([]);
  });

  it("reads robots sitemap directives", async () => {
    fetchSafe.mockResolvedValueOnce({ body: "User-agent: *\nDisallow: /private\nSitemap: https://example.com/index.xml" });
    await expect(readRobots("https://example.com", "/private/a")).resolves.toEqual({ allowed: false, sitemaps: ["https://example.com/index.xml"], rules: [{ userAgent: "*", allow: false, path: "/private" }] });
  });

  it("walks sitemap indexes with limits", async () => {
    fetchSafe
      .mockResolvedValueOnce({ body: "<sitemapindex><sitemap><loc>https://example.com/child.xml</loc></sitemap></sitemapindex>" })
      .mockResolvedValueOnce({ body: "<urlset><url><loc>https://example.com/a#x</loc></url></urlset>" });
    await expect(discoverSitemapUrls(["https://example.com/index.xml"], "https://example.com", { maxUrls: 10, maxDepth: 2 })).resolves.toMatchObject({ urls: ["https://example.com/a"] });
  });

  it("discovers same-origin RSS/Atom item links", async () => {
    fetchSafe.mockResolvedValueOnce({ body: "<rss><channel><item><link>/article</link></item><item><link>https://other.example/no</link></item></channel></rss>" });
    await expect(discoverFeedUrls(["https://example.com/feed.xml"], "https://example.com", 10)).resolves.toMatchObject({ urls: ["https://example.com/article"] });
  });
});
