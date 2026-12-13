function envNumber(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export type CrawlConfig = {
  maxPages: number;
  maxDepth: number;
  maxSitemapUrls: number;
  maxSitemapDepth: number;
  maxFeedItems: number;
  maxQueryParameters: number;
  delayMs: number;
  minContentCharacters: number;
};

export function getCrawlConfig(): CrawlConfig {
  return {
    maxPages: envNumber("INGESTION_MAX_PAGES", 20, 1, 500),
    maxDepth: envNumber("INGESTION_MAX_DEPTH", 2, 0, 10),
    maxSitemapUrls: envNumber("INGESTION_MAX_SITEMAP_URLS", 500, 1, 10_000),
    maxSitemapDepth: envNumber("INGESTION_MAX_SITEMAP_DEPTH", 3, 0, 10),
    maxFeedItems: envNumber("INGESTION_MAX_FEED_ITEMS", 100, 1, 2_000),
    maxQueryParameters: envNumber("INGESTION_MAX_QUERY_PARAMETERS", 4, 0, 20),
    delayMs: envNumber("INGESTION_DELAY_MS", 250, 0, 10_000),
    minContentCharacters: envNumber("INGESTION_MIN_CONTENT_CHARACTERS", 80, 1, 10_000),
  };
}
