import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const queryRaw = vi.fn();
vi.mock("../lib/db", () => ({
  prisma: { website: { findFirst }, $queryRaw: queryRaw },
}));

const embed = vi.fn();
vi.mock("../lib/ai/embeddings/freellmapi", () => ({
  FreeLLMAPIEmbeddingProvider: class {
    model = "gemini-embedding-001";
    embed = embed;
  },
}));

const {
  buildRetrievedContext,
  normalizeRetrievalOptions,
  retrieveRelevantChunks,
} = await import("../lib/rag/retrieval");

describe("RAG retrieval", () => {
  beforeEach(() => {
    findFirst.mockReset();
    queryRaw.mockReset();
    embed.mockReset();
  });

  it("uses safe defaults and bounds retrieval options", () => {
    expect(normalizeRetrievalOptions()).toEqual({
      topK: 5,
      similarityThreshold: 0.2,
    });
    expect(() => normalizeRetrievalOptions({ topK: 0 })).toThrow();
    expect(() => normalizeRetrievalOptions({ topK: 21 })).toThrow();
    expect(() =>
      normalizeRetrievalOptions({ similarityThreshold: 2 }),
    ).toThrow();
  });

  it("verifies tenant ownership before querying vectors", async () => {
    findFirst.mockResolvedValueOnce(null);
    await expect(
      retrieveRelevantChunks("tenant-a", "site-b", "question"),
    ).rejects.toThrow("Website not found");
    expect(queryRaw).not.toHaveBeenCalled();
    expect(embed).not.toHaveBeenCalled();
  });

  it("returns ranked, threshold-filtered chunks from the scoped query", async () => {
    findFirst.mockResolvedValueOnce({ id: "site-a" });
    embed.mockResolvedValueOnce({
      model: "gemini-embedding-001",
      vector: [0.1, 0.2].concat(Array(3070).fill(0)),
    });
    queryRaw.mockResolvedValueOnce([
      {
        id: "doc-2",
        content: "best",
        sourceUrl: "https://example.com/b",
        title: null,
        similarity: 0.92,
        metadata: null,
      },
      {
        id: "doc-1",
        content: "next",
        sourceUrl: "https://example.com/a",
        title: "A",
        similarity: 0.71,
        metadata: {},
      },
    ]);
    const result = await retrieveRelevantChunks(
      "tenant-a",
      "site-a",
      "question",
      { topK: 2, similarityThreshold: 0.7 },
    );
    expect(result.map((item) => item.similarity)).toEqual([0.92, 0.71]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("returns empty results without building a response", async () => {
    findFirst.mockResolvedValueOnce({ id: "site-a" });
    embed.mockResolvedValueOnce({
      model: "gemini-embedding-001",
      vector: Array(3072).fill(0.1),
    });
    queryRaw.mockResolvedValueOnce([]);
    await expect(
      retrieveRelevantChunks("tenant-a", "site-a", "nothing"),
    ).resolves.toEqual([]);
    expect(buildRetrievedContext([])).toBe("");
  });

  it("rejects empty queries and invalid embedding dimensions", async () => {
    await expect(
      retrieveRelevantChunks("tenant-a", "site-a", "  "),
    ).rejects.toThrow();
    findFirst.mockResolvedValueOnce({ id: "site-a" });
    embed.mockResolvedValueOnce({
      model: "gemini-embedding-001",
      vector: [1, 2],
    });
    await expect(
      retrieveRelevantChunks("tenant-a", "site-a", "question"),
    ).rejects.toThrow("dimension mismatch");
  });

  it("builds bounded source-attributed context", () => {
    const context = buildRetrievedContext([
      {
        id: "1",
        content: "hello",
        sourceUrl: "https://example.com",
        title: null,
        similarity: 0.9,
        metadata: null,
      },
    ]);
    expect(context).toContain("Source: https://example.com");
    expect(context).toContain("hello");
  });
});
