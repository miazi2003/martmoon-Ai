import * as cheerio from "cheerio";
import { Prisma } from "../../generated/prisma/client";
import { FreeLLMAPIEmbeddingProvider } from "../ai/embeddings/freellmapi";
import { validateEmbeddingVector } from "../ai/embeddings/freellmapi";
import { logEmbeddingDiagnostic } from "../observability/diagnostics";
import { checkpointChunkDocument, checkpointChunkEmbedding, checkpointCompletedTask, checkpointRobotsPolicy, checkpointSkippedTask, finalizeDrainedCrawlJob, getNextCrawlTask, seedCrawlJob, skipRemainingDiscoveryTasks, type CrawlTaskInput } from "./checkpoint";
import type { ClaimedCrawlJob } from "./jobs";
import { LostCrawlLeaseError, PermanentIngestionError } from "./jobs";
import { getCrawlConfig } from "./crawl-config";
import { chunkText, contentHash } from "./content";
import { discoverFeedUrls } from "./discovery/rss";
import { discoverSameOriginLinks, normalizeUrl } from "./discovery/links";
import { parseSitemapBody } from "./discovery/sitemap";
import { extractHtmlContent } from "./extraction/html";
import { hasMeaningfulContent } from "./extraction/quality";
import { fetchSafe } from "./fetch-safe";
import { getRenderingConfig } from "./rendering/config";
import { LocalPlaywrightRenderer } from "./rendering/local-playwright";
import { RemoteBrowserRenderer } from "./rendering/remote-renderer";
import type { BrowserRenderer } from "./rendering/interface";
import { allowsByRobots, readRobots, type RobotsRule } from "./robots";
import { prisma } from "../db";

export type IngestionBatchResult = { state: "CONTINUATION" | "COMPLETED" | "FAILED"; workUnits: number };
export type BatchBudget = { maxWorkUnits: number; shouldContinue: (minimumRemainingMs?: number) => boolean; leaseIsActive: () => boolean; signal?: AbortSignal; deadlineAt?: number };

const MIN_NETWORK_UNIT_MS = 45_000;
const MIN_EMBED_UNIT_MS = 35_000;

function isPermanentPageError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /Website returned HTTP (400|401|403|404|410)\b/.test(message) || error instanceof PermanentIngestionError;
}

function asJson(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function isAllowedByCrawlRobots(rules: RobotsRule[], url: URL) {
  return allowsByRobots(rules, `${url.pathname}${url.search}`);
}

async function taskForPage(job: ClaimedCrawlJob, task: { id: string; url: string; depth: number }, origin: string, maxPageTasks: number, pagesCrawled: number, robotsRules: RobotsRule[], budget: BatchBudget) {
  const config = getCrawlConfig();
  const url = new URL(task.url);
  if (!isAllowedByCrawlRobots(robotsRules, url)) {
    await checkpointSkippedTask(job, task.id, "Blocked by robots.txt");
    return { crawled: 0, found: 0 };
  }
  const fetched = await fetchSafe(task.url, origin, {
    signal: budget.signal,
    deadlineAt: budget.deadlineAt,
    allowUrl: (target) => isAllowedByCrawlRobots(robotsRules, target),
  });
  let extracted = extractHtmlContent(fetched.body, fetched.url.toString());
  const rendering = getRenderingConfig();
  let renderer: BrowserRenderer | undefined;
  if (!hasMeaningfulContent(extracted.text, config.minContentCharacters) && rendering.enabled) {
    renderer = rendering.mode === "remote"
      ? rendering.endpoint ? new RemoteBrowserRenderer(rendering.endpoint) : undefined
      : new LocalPlaywrightRenderer();
    if (renderer) {
      try {
        const rendered = await renderer.render({ url: fetched.url.toString(), origin, timeoutMs: rendering.timeoutMs, maxResponseBytes: rendering.maxResponseBytes, settleMs: rendering.settleMs });
        extracted = extractHtmlContent(rendered.html, rendered.url);
      } catch (error) {
        console.warn(JSON.stringify({ event: "ingestion_rendering_fallback", reason: error instanceof Error ? error.name : "render_failed" }));
      } finally {
        await renderer.close?.();
      }
    }
  }

  const additions: CrawlTaskInput[] = [];
  if (task.depth < config.maxDepth) {
    const remainingPageSlots = Math.max(0, maxPageTasks - pagesCrawled);
    const knownPageTasks = await prisma.crawlTask.count({ where: { jobId: job.id, kind: "PAGE" } });
    for (const link of discoverSameOriginLinks(fetched.body, fetched.url.toString(), origin, config.maxQueryParameters).slice(0, Math.max(0, Math.min(remainingPageSlots, config.maxSitemapUrls - knownPageTasks))))
      additions.push({ kind: "PAGE", url: link, depth: task.depth + 1 });
    const $ = cheerio.load(fetched.body);
    const feedLinks = $("link[rel='alternate']").map((_, el) => $(el).attr("href") || "").get()
      .map((href) => normalizeUrl(href, fetched.url.toString(), config.maxQueryParameters))
      .filter((value): value is string => value !== null)
      .filter((value) => new URL(value).origin === origin);
    for (const feedUrl of [...new Set(feedLinks)].slice(0, 10)) additions.push({ kind: "FEED", url: feedUrl, depth: task.depth + 1 });
  }

  const meaningful = hasMeaningfulContent(extracted.text, config.minContentCharacters);
  if (meaningful) {
    for (const [chunkIndex, chunk] of chunkText(extracted.text).entries()) additions.push({
      kind: "CHUNK", url: fetched.url.toString(), chunkIndex, content: chunk,
      contentHash: contentHash(chunk), title: extracted.title, metadata: asJson(extracted.metadata),
    });
  }
  await checkpointCompletedTask(job, task.id, additions, { crawled: 1, found: meaningful ? 1 : 0 });
  return { crawled: 1, found: meaningful ? 1 : 0 };
}

async function taskForSitemap(job: ClaimedCrawlJob, task: { id: string; url: string; depth: number }, origin: string, robotsRules: RobotsRule[], budget: BatchBudget) {
  const config = getCrawlConfig();
  if (task.depth > config.maxSitemapDepth) {
    await checkpointSkippedTask(job, task.id, "Sitemap depth limit reached");
    return;
  }
  const taskUrl = new URL(task.url);
  if (!isAllowedByCrawlRobots(robotsRules, taskUrl)) {
    await checkpointSkippedTask(job, task.id, "Blocked by robots.txt");
    return;
  }
  const { body } = await fetchSafe(task.url, origin, {
    signal: budget.signal,
    deadlineAt: budget.deadlineAt,
    allowUrl: (target) => isAllowedByCrawlRobots(robotsRules, target),
  });
  const parsed = parseSitemapBody(body, origin, config.maxSitemapUrls);
  const existingSitemaps = await prisma.crawlTask.count({ where: { jobId: job.id, kind: "SITEMAP" } });
  const existingPages = await prisma.crawlTask.count({ where: { jobId: job.id, kind: "PAGE" } });
  const additions: CrawlTaskInput[] = parsed.kind === "index"
    ? parsed.urls.slice(0, Math.max(0, config.maxSitemapUrls - existingSitemaps)).map((url) => ({ kind: "SITEMAP", url, depth: task.depth + 1 }))
    : parsed.urls.slice(0, Math.max(0, config.maxSitemapUrls - existingPages)).map((url) => ({ kind: "PAGE", url, depth: 0 }));
  await checkpointCompletedTask(job, task.id, additions);
}

async function taskForFeed(job: ClaimedCrawlJob, task: { id: string; url: string; depth: number }, origin: string, robotsRules: RobotsRule[], budget: BatchBudget) {
  const config = getCrawlConfig();
  const taskUrl = new URL(task.url);
  if (!isAllowedByCrawlRobots(robotsRules, taskUrl)) {
    await checkpointSkippedTask(job, task.id, "Blocked by robots.txt");
    return;
  }
  const feed = await discoverFeedUrls([task.url], origin, config.maxFeedItems, {
    signal: budget.signal,
    deadlineAt: budget.deadlineAt,
    allowUrl: (target) => isAllowedByCrawlRobots(robotsRules, target),
  });
  const knownPageTasks = await prisma.crawlTask.count({ where: { jobId: job.id, kind: "PAGE" } });
  const urls = feed.urls.slice(0, Math.max(0, config.maxSitemapUrls - knownPageTasks));
  await checkpointCompletedTask(job, task.id, urls.map((url) => ({ kind: "PAGE", url, depth: task.depth })));
}

async function taskForChunk(job: ClaimedCrawlJob, task: { id: string; url: string; chunkIndex: number; content: string | null; contentHash: string | null; title: string | null; metadata: Prisma.JsonValue | null; embedding: Prisma.JsonValue | null; embeddingModel: string | null }, budget: BatchBudget) {
  if (!task.content || !task.contentHash) throw new PermanentIngestionError("Crawl chunk checkpoint is incomplete");
  if (!budget.leaseIsActive()) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
  const existing = await prisma.document.findFirst({ where: { websiteId: job.websiteId, contentHash: task.contentHash, chunkIndex: task.chunkIndex }, select: { id: true } });
  let input: Parameters<typeof checkpointChunkDocument>[3];
  if (!existing) {
    const embeddingProvider = new FreeLLMAPIEmbeddingProvider();
    let embedding: number[] | null = null;
    if (task.embeddingModel === embeddingProvider.model && Array.isArray(task.embedding)) {
      try { embedding = validateEmbeddingVector(task.embedding, 3072); } catch { embedding = null; }
    }
    if (!embedding) {
      let vectorFromProvider: number[];
      try {
        const response = await embeddingProvider.embed(task.content, budget.signal);
        if (response.vector.length !== 3072) throw new PermanentIngestionError("Embedding dimension mismatch");
        vectorFromProvider = validateEmbeddingVector(response.vector, 3072);
      } catch (error) {
        if (error instanceof PermanentIngestionError) throw error;
        logEmbeddingDiagnostic(job.id, embeddingProvider.model, "embedding_request", error);
        throw error;
      }
      // This separate tenant/job-scoped checkpoint closes the large window
      // between the provider response and the atomic Document/task commit.
      await checkpointChunkEmbedding(job, task.id, vectorFromProvider, embeddingProvider.model);
      embedding = vectorFromProvider;
    }
    if (!budget.leaseIsActive()) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
    const vector = `[${embedding.join(",")}]`;
    input = { sourceUrl: task.url, title: task.title, content: task.content, contentHash: task.contentHash, chunkIndex: task.chunkIndex, embedding: vector, metadata: task.metadata as Prisma.InputJsonValue | null };
  }
  if (!budget.leaseIsActive()) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
  await checkpointChunkDocument(job, task.id, existing ? null : crypto.randomUUID(), input);
}

export async function processCrawlJobBatch(job: ClaimedCrawlJob, budget: BatchBudget): Promise<IngestionBatchResult> {
  const website = await prisma.website.findFirst({ where: { id: job.websiteId, userId: job.userId }, select: { url: true } });
  if (!website) throw new PermanentIngestionError("Website not found");
  const root = new URL(website.url);
  const seeded = await prisma.crawlTask.count({ where: { jobId: job.id } });
  const jobState = await prisma.crawlJob.findUnique({ where: { id: job.id }, select: { pagesCrawled: true, robotsRules: true } });
  let robotsRules = jobState?.robotsRules as RobotsRule[] | null;
  if (!seeded) {
    if (!budget.shouldContinue(MIN_NETWORK_UNIT_MS)) return { state: "CONTINUATION", workUnits: 0 };
    const robots = await readRobots(root.origin, "/", { signal: budget.signal, deadlineAt: budget.deadlineAt });
    robotsRules = robots.rules;
    const crawlConfig = getCrawlConfig();
    const rootPage = normalizeUrl(root.toString(), root.origin, crawlConfig.maxQueryParameters);
    const sitemaps = robots.sitemaps
      .map((url) => normalizeUrl(url, root.origin, crawlConfig.maxQueryParameters))
      .filter((url): url is string => url !== null && new URL(url).origin === root.origin);
    await seedCrawlJob(job, rootPage ?? root.toString(), sitemaps, robots.allowed, robotsRules);
  } else if (!robotsRules) {
    if (!budget.shouldContinue(MIN_NETWORK_UNIT_MS)) return { state: "CONTINUATION", workUnits: 0 };
    const robots = await readRobots(root.origin, "/", { signal: budget.signal, deadlineAt: budget.deadlineAt });
    robotsRules = robots.rules;
    await checkpointRobotsPolicy(job, robotsRules);
  }

  let workUnits = 0;
  while (workUnits < budget.maxWorkUnits && budget.leaseIsActive()) {
    const progress = await prisma.crawlJob.findUnique({ where: { id: job.id }, select: { pagesCrawled: true } });
    if ((progress?.pagesCrawled ?? 0) >= getCrawlConfig().maxPages) await skipRemainingDiscoveryTasks(job);
    const task = await getNextCrawlTask(job);
    if (!task) break;
    const minTime = task.kind === "CHUNK" ? MIN_EMBED_UNIT_MS : MIN_NETWORK_UNIT_MS;
    if (!budget.shouldContinue(minTime)) break;
    try {
      if (task.kind === "PAGE") await taskForPage(job, task, root.origin, getCrawlConfig().maxSitemapUrls, progress?.pagesCrawled ?? 0, robotsRules ?? [], budget);
      else if (task.kind === "SITEMAP") await taskForSitemap(job, task, root.origin, robotsRules ?? [], budget);
      else if (task.kind === "FEED") await taskForFeed(job, task, root.origin, robotsRules ?? [], budget);
      else await taskForChunk(job, task, budget);
      workUnits++;
    } catch (error) {
      if (error instanceof LostCrawlLeaseError) throw error;
      if (task.kind !== "CHUNK" && isPermanentPageError(error)) {
        await checkpointSkippedTask(job, task.id, error instanceof Error ? error.message : "Permanent website response");
        workUnits++;
        continue;
      }
      throw error;
    }
  }
  if (!budget.leaseIsActive()) throw new LostCrawlLeaseError("Crawl job lease is no longer owned");
  const terminal = await finalizeDrainedCrawlJob(job);
  if (terminal === "COMPLETED" || terminal === "FAILED") return { state: terminal, workUnits };
  return { state: "CONTINUATION", workUnits };
}
