import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { FreeLLMAPIEmbeddingProvider } from "../ai/embeddings/freellmapi";
import { crawlWebsite } from "./crawler";
import { chunkText, contentHash } from "./content";
import { logEmbeddingDiagnostic } from "../observability/diagnostics";

const EMBEDDING_DIMENSIONS = 3072;

function vectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

export async function ingestWebsite(
  websiteId: string,
  userId: string,
  jobId: string,
  leaseToken: string,
  leaseIsActive: () => boolean = () => true,
) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId },
  });
  if (!website) throw new Error("Website not found");
  const embeddingProvider = new FreeLLMAPIEmbeddingProvider();
  try {
    const running = await prisma.crawlJob.findFirst({ where: { id: jobId, websiteId: website.id, status: "RUNNING", leaseToken } });
    if (!running) return { documents: 0, pages: 0 };
    await prisma.website.updateMany({ where: { id: website.id, userId, crawlJobs: { some: { id: jobId, status: "RUNNING", leaseToken } } }, data: { status: "CRAWLING" } });
    const pages = await crawlWebsite(website.url);
    if (pages.length === 0)
      throw new Error("No crawlable content found");
    let documents = 0;
    for (const page of pages) {
      if (!leaseIsActive()) throw new Error("Ingestion job lease was lost");
      for (const [chunkIndex, chunk] of chunkText(page.text).entries()) {
        if (!leaseIsActive()) throw new Error("Ingestion job lease was lost");
        const hash = contentHash(chunk);
        const existing = await prisma.document.findFirst({
          where: { websiteId: website.id, contentHash: hash, chunkIndex },
        });
        if (existing) continue;
        let embedding;
        try {
          embedding = await embeddingProvider.embed(chunk);
        } catch (error) {
          logEmbeddingDiagnostic(jobId, embeddingProvider.model, "embedding_request", error);
          throw error;
        }
        if (embedding.vector.length !== EMBEDDING_DIMENSIONS)
          throw new Error("Embedding dimension mismatch");
        const id = crypto.randomUUID();
        const inserted = await prisma.$executeRaw(
          Prisma.sql`INSERT INTO "Document" ("id", "websiteId", "sourceUrl", "title", "content", "contentHash", "chunkIndex", "embedding", "metadata", "createdAt", "updatedAt") SELECT ${id}, ${website.id}, ${page.url}, ${page.title ?? null}, ${chunk}, ${hash}, ${chunkIndex}, ${vectorLiteral(embedding.vector)}::vector, ${JSON.stringify(page.metadata)}::jsonb, NOW(), NOW() WHERE ${leaseIsActive()} AND EXISTS (SELECT 1 FROM "CrawlJob" WHERE "id" = ${jobId} AND "websiteId" = ${website.id} AND "status" = 'RUNNING'::"CrawlStatus" AND "leaseToken" = ${leaseToken} AND "leaseExpiresAt" > NOW()) ON CONFLICT ("websiteId", "contentHash", "chunkIndex") DO NOTHING`,
        );
        if (!inserted) {
          const ownsLease = await prisma.crawlJob.findFirst({ where: { id: jobId, websiteId: website.id, status: "RUNNING", leaseToken, leaseExpiresAt: { gt: new Date() } }, select: { id: true } });
          if (!ownsLease || !leaseIsActive()) throw new Error("Ingestion job lease was lost");
        } else documents++;
      }
    }
    const completed = await prisma.crawlJob.updateMany({
      where: { id: jobId, websiteId: website.id, status: "RUNNING", leaseToken },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        leaseToken: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
        nextRetryAt: null,
        pagesFound: pages.length,
        pagesCrawled: pages.length,
      },
    });
    if (!completed.count) throw new Error("Ingestion job lease was lost");
    await prisma.website.updateMany({ where: { id: website.id, userId, crawlJobs: { some: { id: jobId, status: "COMPLETED", leaseToken: null } } }, data: { status: "ACTIVE", lastCrawledAt: new Date() } });
    return { documents, pages: pages.length };
  } catch (error) {
    throw error instanceof Error ? error : new Error("Ingestion failed");
  }
}
