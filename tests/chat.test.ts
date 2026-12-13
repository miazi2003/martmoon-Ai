import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const create = vi.fn();
const createMany = vi.fn();
vi.mock("../lib/db", () => ({
  prisma: { conversation: { findFirst, create }, message: { createMany } },
}));
const authenticate = vi.fn();
vi.mock("../lib/security/api-key", () => ({
  authenticateApiKey: authenticate,
}));
const retrieve = vi.fn();
const buildContext = vi.fn();
const selectContextChunks = vi.fn((chunks: unknown[]) => chunks);
const getSourceUrls = vi.fn((chunks: { sourceUrl: string }[]) => [
  ...new Set(chunks.map((chunk) => chunk.sourceUrl)),
]);
vi.mock("../lib/rag/retrieval", () => ({
  retrieveRelevantChunks: retrieve,
  buildRetrievedContext: buildContext,
  selectRetrievedChunksForContext: selectContextChunks,
  getRetrievedSourceUrls: getSourceUrls,
}));
const complete = vi.fn();
vi.mock("../lib/ai/providers", () => ({
  createChatProvider: () => ({ complete }),
}));
vi.mock("../lib/usage/service", () => ({
  reserveUsage: vi
    .fn()
    .mockResolvedValue({
      accepted: true,
      duplicate: false,
      status: "RESERVED",
    }),
  finalizeUsage: vi.fn().mockResolvedValue(null),
}));

const { answerWebsiteQuestion } = await import("../lib/chat/service");

describe("website chat service", () => {
  beforeEach(() => {
    findFirst.mockReset();
    create.mockReset();
    createMany.mockReset();
    authenticate.mockReset();
    retrieve.mockReset();
    buildContext.mockReset();
    selectContextChunks.mockClear();
    getSourceUrls.mockClear();
    complete.mockReset();
  });

  it("rejects missing or cross-website API keys", async () => {
    authenticate.mockResolvedValueOnce(null);
    await expect(
      answerWebsiteQuestion({
        apiKey: null,
        websiteId: "site-a",
        question: "Hi",
      }),
    ).rejects.toThrow("Unauthorized");
    authenticate.mockResolvedValueOnce({
      userId: "user-a",
      websiteId: "site-b",
    });
    await expect(
      answerWebsiteQuestion({
        apiKey: "key",
        websiteId: "site-a",
        question: "Hi",
      }),
    ).rejects.toThrow("Unauthorized");
  });

  it("rejects conversations belonging to another tenant", async () => {
    authenticate.mockResolvedValueOnce({
      userId: "user-a",
      websiteId: "site-a",
    });
    findFirst.mockResolvedValueOnce(null);
    await expect(
      answerWebsiteQuestion({
        apiKey: "key",
        websiteId: "site-a",
        conversationId: "other",
        question: "Hi",
      }),
    ).rejects.toThrow("Conversation not found");
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("retrieves context, generates an answer, persists messages, and returns sources", async () => {
    authenticate.mockResolvedValueOnce({
      userId: "user-a",
      websiteId: "site-a",
    });
    create.mockResolvedValueOnce({ id: "conversation-a" });
    retrieve.mockResolvedValueOnce([
      {
        id: "doc-a",
        content: "Answer material",
        sourceUrl: "https://example.com/help",
        title: null,
        similarity: 0.9,
        metadata: null,
      },
    ]);
    buildContext.mockReturnValueOnce(
      "Source: https://example.com/help\nAnswer material",
    );
    complete.mockResolvedValueOnce({
      content: "The answer",
      model: "gemini-2.5-flash",
      provider: "gemini",
      usage: { totalTokens: 12 },
    });
    const result = await answerWebsiteQuestion({
      apiKey: "key",
      websiteId: "site-a",
      question: "What?",
    });
    expect(result).toEqual({
      conversationId: "conversation-a",
      answer: "The answer",
      sources: ["https://example.com/help"],
      model: "gemini-2.5-flash",
      provider: "gemini",
    });
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: "system",
            content: expect.stringContaining("Answer material"),
          }),
        ]),
      }),
    );
    expect(createMany).toHaveBeenCalled();
  });

  it("handles empty retrieval context without inventing retrieval data", async () => {
    authenticate.mockResolvedValueOnce({
      userId: "user-a",
      websiteId: "site-a",
    });
    create.mockResolvedValueOnce({ id: "conversation-a" });
    retrieve.mockResolvedValueOnce([]);
    buildContext.mockReturnValueOnce("");
    complete.mockResolvedValueOnce({
      content: "That information is unavailable on this website.",
      model: "model",
      provider: "test",
    });
    const result = await answerWebsiteQuestion({
      apiKey: "key",
      websiteId: "site-a",
      question: "Unknown?",
    });
    expect(result.sources).toEqual([]);
    expect(complete.mock.calls[0][0].messages[0].content).toContain(
      "No relevant website context was found",
    );
  });

  it("normalizes LLM failures", async () => {
    authenticate.mockResolvedValueOnce({
      userId: "user-a",
      websiteId: "site-a",
    });
    create.mockResolvedValueOnce({ id: "conversation-a" });
    retrieve.mockResolvedValueOnce([]);
    buildContext.mockReturnValueOnce("");
    complete.mockRejectedValueOnce(new Error("provider secret details"));
    await expect(
      answerWebsiteQuestion({
        apiKey: "key",
        websiteId: "site-a",
        question: "Hi",
      }),
    ).rejects.toThrow("provider secret details");
  });
});
