import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { FreeLLMAPIEmbeddingProvider } from "../ai/embeddings/freellmapi";
import { crawlWebsite } from "./crawler";
import { chunkText, contentHash } from "./content";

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
  await prisma.website.update({
    where: { id: website.id },
    data: { status: "CRAWLING" },
  });
  try {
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
        const embedding = await embeddingProvider.embed(chunk);
        if (embedding.vector.length !== EMBEDDING_DIMENSIONS)
          throw new Error("Embedding dimension mismatch");
        const id = crypto.randomUUID();
        await prisma.$executeRaw(
          Prisma.sql`INSERT INTO "Document" ("id", "websiteId", "sourceUrl", "title", "content", "contentHash", "chunkIndex", "embedding", "metadata", "createdAt", "updatedAt") VALUES (${id}, ${website.id}, ${page.url}, ${page.title ?? null}, ${chunk}, ${hash}, ${chunkIndex}, ${vectorLiteral(embedding.vector)}::vector, ${JSON.stringify(page.metadata)}::jsonb, NOW(), NOW())`,
        );
        documents++;
      }
    await prisma.crawlJob.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        pagesFound: pages.length,
        pagesCrawled: pages.length,
      },
    });
    await prisma.website.update({
      where: { id: website.id },
      data: { status: "ACTIVE", lastCrawledAt: new Date() },
    });
    return { documents, pages: pages.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ingestion failed";
    await prisma.crawlJob.update({
      where: { id: jobId },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: message.slice(0, 500),
      },
    });
    await prisma.website.update({
      where: { id: website.id },
      data: { status: "ERROR" },
    });
    throw new Error("Website ingestion failed");
  }
}
