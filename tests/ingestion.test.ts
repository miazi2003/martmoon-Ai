import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ tasks: [] as Array<Record<string, unknown>>, pagesFound: 0, pagesCrawled: 0, documents: new Set<string>(), robotsRules: null as unknown, failCheckpointOnce: false, failEmbeddingCheckpointOnce: false }));
const { websiteFindFirst, taskCount, documentFindFirst, embed, fetchSafe, readRobots, render } = vi.hoisted(() => ({ websiteFindFirst: vi.fn(), taskCount: vi.fn(), documentFindFirst: vi.fn(), embed: vi.fn(), fetchSafe: vi.fn(), readRobots: vi.fn(), render: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { website: { findFirst: websiteFindFirst }, crawlTask: { count: taskCount }, crawlJob: { findUnique: vi.fn(async () => ({ pagesCrawled: state.pagesCrawled, pagesFound: state.pagesFound, robotsRules: state.robotsRules })) }, document: { findFirst: documentFindFirst } } }));
vi.mock("../lib/ai/embeddings/gemini", () => ({ GeminiEmbeddingProvider: class { model = "test"; embed = embed; }, validateEmbeddingVector: (value: number[]) => value }));
vi.mock("../lib/ingestion/fetch-safe", async (importOriginal) => ({ ...await importOriginal<typeof import("../lib/ingestion/fetch-safe")>(), fetchSafe }));
vi.mock("../lib/ingestion/robots", () => ({ readRobots, allowsByRobots: vi.fn((rules: Array<{ allow: boolean; path: string }>, path: string) => {
  const matching = rules.filter((rule) => path.startsWith(rule.path));
  return !matching.length || matching[matching.length - 1].allow;
}) }));
vi.mock("../lib/ingestion/discovery/rss", () => ({ discoverFeedUrls: vi.fn(async () => ({ urls: [] })) }));
vi.mock("../lib/ingestion/checkpoint", () => ({
  checkpointRobotsPolicy: vi.fn(async (_job, rules: unknown) => { state.robotsRules = rules; }),
  checkpointChunkEmbedding: vi.fn(async (_job, id: string, embedding: number[], model: string) => {
    if (state.failEmbeddingCheckpointOnce) { state.failEmbeddingCheckpointOnce = false; throw new Error("simulated interruption before embedding checkpoint commit"); }
    const task = state.tasks.find((candidate) => candidate.id === id)!;
    task.embedding = embedding;
    task.embeddingModel = model;
  }),
  seedCrawlJob: vi.fn(async (_job, url: string, _sitemaps: string[], _includeRoot: boolean, rules: unknown) => { state.robotsRules = rules; if (!state.tasks.length) state.tasks.push({ id: "root", kind: "PAGE", status: "PENDING", url, depth: 0, chunkIndex: 0, embedding: null, embeddingModel: null }); }),
  getNextCrawlTask: vi.fn(async () => state.tasks.find((task) => task.status === "PENDING") ?? null),
  checkpointCompletedTask: vi.fn(async (_job, id: string, additions: Array<Record<string, unknown>> = [], counts?: { crawled: number; found: number }) => {
    const task = state.tasks.find((candidate) => candidate.id === id)!;
    task.status = "COMPLETED";
    task.content = null;
    task.embedding = null;
    state.tasks.push(...additions.map((addition, index) => ({ ...addition, id: `${id}-${index}`, status: "PENDING" })));
    if (counts) { state.pagesCrawled += counts.crawled; state.pagesFound += counts.found; }
    return true;
  }),
  checkpointSkippedTask: vi.fn(async (_job, id: string) => { const task = state.tasks.find((candidate) => candidate.id === id)!; task.status = "SKIPPED"; return true; }),
  checkpointChunkDocument: vi.fn(async (_job, id: string, documentId: string | null) => {
    const task = state.tasks.find((candidate) => candidate.id === id)!;
    if (state.failCheckpointOnce) { state.failCheckpointOnce = false; throw new Error("simulated interruption before document transaction commit"); }
    if (documentId) state.documents.add(documentId);
    task.status = "COMPLETED";
    task.content = null;
    task.embedding = null;
    task.embeddingModel = null;
  }),
  skipRemainingDiscoveryTasks: vi.fn(async () => undefined),
  finalizeDrainedCrawlJob: vi.fn(async () => state.tasks.some((task) => task.status === "PENDING") ? "CONTINUATION" : state.pagesFound ? "COMPLETED" : "FAILED"),
}));
vi.mock("../lib/observability/diagnostics", () => ({ logEmbeddingDiagnostic: vi.fn(), logIngestionProgress: vi.fn() }));
vi.mock("../lib/ingestion/rendering/local-playwright", () => ({ LocalPlaywrightRenderer: class { render = render; } }));
vi.mock("../lib/ingestion/rendering/serverless-playwright", () => ({ ServerlessPlaywrightRenderer: class { render = render; } }));
vi.mock("../lib/ingestion/rendering/playwright-renderer", () => ({ BrowserRenderBlockedError: class extends Error {}, BrowserRenderError: class extends Error {} }));

import { processCrawlJobBatch } from "../lib/ingestion/process-batch";
import { discoverSameOriginLinks } from "../lib/ingestion/discovery/links";
import type { ClaimedCrawlJob } from "../lib/ingestion/jobs";

const job: ClaimedCrawlJob = { id: "job-1", websiteId: "site-1", userId: "tenant-1", leaseToken: "lease-1", attempts: 0, maxAttempts: 5 };
const originalCrawlConfig = Object.fromEntries(["INGESTION_MAX_DEPTH", "INGESTION_MAX_SITEMAP_URLS", "INGESTION_MAX_PAGES", "INGESTION_RENDERING_ENABLED", "INGESTION_RENDERING_MODE", "VERCEL"].map((key) => [key, process.env[key]]));

describe("checkpointed ingestion", () => {
  beforeEach(() => {
    process.env.INGESTION_MAX_DEPTH = "2";
    process.env.INGESTION_MAX_SITEMAP_URLS = "20";
    process.env.INGESTION_MAX_PAGES = "20";
    delete process.env.INGESTION_RENDERING_ENABLED;
    delete process.env.INGESTION_RENDERING_MODE;
    delete process.env.VERCEL;
    state.tasks = []; state.pagesFound = 0; state.pagesCrawled = 0; state.documents.clear(); state.robotsRules = null; state.failCheckpointOnce = false; state.failEmbeddingCheckpointOnce = false;
    websiteFindFirst.mockReset().mockResolvedValue({ url: "https://example.com/" });
    fetchSafe.mockReset().mockImplementation(async (url: string) => ({ url: new URL(url), body: url.endsWith("/child") ? "<main>Short child</main>" : `<main>${"Useful website information ".repeat(8)}</main><a href='/child'>child</a>` }));
    readRobots.mockReset().mockResolvedValue({ allowed: true, sitemaps: [], rules: [] });
    taskCount.mockImplementation(async ({ where }: { where: { kind?: string } }) => where.kind
      ? state.tasks.filter((task) => task.kind === where.kind).length
      : state.tasks.length);
    documentFindFirst.mockImplementation(async ({ where }: { where: { contentHash: string; chunkIndex: number } }) => state.documents.size && state.tasks.some((task) => task.kind === "CHUNK" && task.contentHash === where.contentHash && task.chunkIndex === where.chunkIndex) ? { id: "existing" } : null);
    embed.mockReset().mockResolvedValue({ vector: Array(3072).fill(0.25) });
    render.mockReset();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalCrawlConfig)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("resumes persisted page and chunk work after interruption without re-embedding completed documents", async () => {
    expect(discoverSameOriginLinks(`<main>${"Useful website information ".repeat(8)}</main><a href="/child">child</a>`, "https://example.com/", "https://example.com", 4)).toEqual(["https://example.com/child"]);
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };
    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "CONTINUATION", workUnits: 1 });
    expect(state.tasks.map((task) => task.kind)).toEqual(["PAGE", "PAGE", "CHUNK"]);
    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "CONTINUATION", workUnits: 1 });
    state.failCheckpointOnce = true;
    await expect(processCrawlJobBatch(job, budget)).rejects.toThrow("before document transaction commit");
    expect(state.documents.size).toBe(0);
    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "COMPLETED", workUnits: 1 });
    expect(embed).toHaveBeenCalledOnce();
    expect(state.documents.size).toBe(1);
    expect(state.tasks.every((task) => task.status !== "PENDING")).toBe(true);
  });

  it("repeats an at-least-once embedding if a crash happens before its result checkpoint commits", async () => {
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };
    await processCrawlJobBatch(job, budget);
    await processCrawlJobBatch(job, budget);
    state.failEmbeddingCheckpointOnce = true;
    await expect(processCrawlJobBatch(job, budget)).rejects.toThrow("before embedding checkpoint commit");
    expect(embed).toHaveBeenCalledOnce();
    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "COMPLETED" });
    expect(embed).toHaveBeenCalledTimes(2);
    expect(state.documents.size).toBe(1);
  });

  it("does not process or checkpoint when the lease is inactive", async () => {
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => false };
    await expect(processCrawlJobBatch(job, budget)).rejects.toThrow("lease");
  });

  it.each([
    ["SITEMAP", "https://example.com/private/sitemap.xml"],
    ["FEED", "https://example.com/private/feed.xml"],
  ])("skips a disallowed %s URL without fetching it", async (kind, url) => {
    state.robotsRules = [{ userAgent: "*", allow: false, path: "/private" }];
    state.tasks = [{ id: "policy-task", kind, status: "PENDING", url, depth: 0, chunkIndex: 0 }];
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };

    await processCrawlJobBatch(job, budget);

    expect(fetchSafe).not.toHaveBeenCalled();
    expect(state.tasks[0].status).toBe("SKIPPED");
  });

  it("does not begin crawl or redirect requests when robots retrieval fails", async () => {
    readRobots.mockRejectedValueOnce(new Error("robots policy unavailable"));
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };

    await expect(processCrawlJobBatch(job, budget)).rejects.toThrow("robots policy unavailable");

    expect(fetchSafe).not.toHaveBeenCalled();
    expect(state.tasks).toHaveLength(0);
  });

  it("rejects a crawl job whose website is outside the claiming tenant", async () => {
    websiteFindFirst.mockResolvedValueOnce(null);
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };
    await expect(processCrawlJobBatch(job, budget)).rejects.toThrow("Website not found");
    expect(websiteFindFirst).toHaveBeenCalledWith({ where: { id: job.websiteId, userId: job.userId }, select: { url: true } });
    expect(state.tasks).toHaveLength(0);
  });

  it("does not start a work unit when the time budget is exhausted", async () => {
    const budget = { maxWorkUnits: 1, shouldContinue: () => false, leaseIsActive: () => true };
    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "CONTINUATION", workUnits: 0 });
    expect(state.tasks).toHaveLength(0);
  });

  it("extracts and discovers links from JavaScript-rendered HTML through the normal checkpoint pipeline", async () => {
    process.env.INGESTION_RENDERING_ENABLED = "true";
    fetchSafe.mockResolvedValueOnce({ url: new URL("https://example.com/"), body: "<html><body><div id='root'></div></body></html>" });
    render.mockResolvedValueOnce({
      url: "https://example.com/",
      html: `<html><head><title>Rendered SPA</title></head><body><main><h1>Rendered SPA</h1><p>${"JavaScript website content ".repeat(8)}</p><a href="/rendered-route">Rendered route</a></main></body></html>`,
    });
    const budget = { maxWorkUnits: 1, shouldContinue: () => true, leaseIsActive: () => true };

    await expect(processCrawlJobBatch(job, budget)).resolves.toMatchObject({ state: "CONTINUATION", workUnits: 1 });

    expect(render).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledWith(expect.objectContaining({ url: "https://example.com/", allowUrl: expect.any(Function) }));
    expect(state.tasks).toContainEqual(expect.objectContaining({ kind: "PAGE", url: "https://example.com/rendered-route", status: "PENDING" }));
    expect(state.tasks.some((task) => task.kind === "CHUNK" && String(task.content).includes("JavaScript website content"))).toBe(true);
    expect(state.pagesFound).toBe(1);
  });
});
