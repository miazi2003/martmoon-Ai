import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { FreeLLMAPIEmbeddingProvider } from "../ai/embeddings/freellmapi";
import { crawlWebsite } from "./crawler";
import { chunkText, contentHash } from "./content";
import { AIProviderError } from "../ai/errors";
import { logEmbeddingDiagnostic } from "../observability/diagnostics";

const EMBEDDING_DIMENSIONS = 3072;

function vectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

export async function ingestWebsite(
  websiteId: string,
  userId: string,
  jobId: string,
) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId },
  });
  if (!website) throw new Error("Website not found");
  const embeddingProvider = new FreeLLMAPIEmbeddingProvider();
  try {
    const running = await prisma.crawlJob.updateMany({
      where: { id: jobId, websiteId: website.id, status: "QUEUED" },
      data: { status: "RUNNING", startedAt: new Date() },
    });
    if (!running.count) return { documents: 0, pages: 0 };
    await prisma.website.update({ where: { id: website.id }, data: { status: "CRAWLING" } });
    const pages = await crawlWebsite(website.url);
    if (pages.length === 0)
      throw new Error("No crawlable content found");
    let documents = 0;
    for (const page of pages)
      for (const [chunkIndex, chunk] of chunkText(page.text).entries()) {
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
        await prisma.$executeRaw(
          Prisma.sql`INSERT INTO "Document" ("id", "websiteId", "sourceUrl", "title", "content", "contentHash", "chunkIndex", "embedding", "metadata", "createdAt", "updatedAt") VALUES (${id}, ${website.id}, ${page.url}, ${page.title ?? null}, ${chunk}, ${hash}, ${chunkIndex}, ${vectorLiteral(embedding.vector)}::vector, ${JSON.stringify(page.metadata)}::jsonb, NOW(), NOW())`,
        );
        documents++;
      }
    await prisma.website.update({ where: { id: website.id }, data: { status: "ACTIVE", lastCrawledAt: new Date() } });
    await prisma.crawlJob.updateMany({
      where: { id: jobId, websiteId: website.id, status: "RUNNING" },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        pagesFound: pages.length,
        pagesCrawled: pages.length,
      },
    });
    return { documents, pages: pages.length };
  } catch (error) {
    const message = error instanceof AIProviderError ? "Embedding provider unavailable. Please try again later." : error instanceof Error && error.message === "No crawlable content found" ? error.message : "Website ingestion failed. Please try again later.";
    const failed = await prisma.crawlJob.updateMany({
      where: { id: jobId, websiteId: website.id, status: "RUNNING" },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: message,
      },
    });
    if (failed.count) await prisma.website.update({
      where: { id: website.id },
      data: { status: "ERROR" },
    });
    throw new Error("Website ingestion failed", { cause: error });
  }
}
