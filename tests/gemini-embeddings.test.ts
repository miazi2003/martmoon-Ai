import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiEmbeddingProvider } from "../lib/ai/embeddings/gemini";

describe("native Gemini embeddings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("requests gemini-embedding-001 with 3072 dimensions and the supplied task type", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ embedding: { values: Array(3072).fill(0.125) } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    const result = await provider.embed("example content", undefined, "RETRIEVAL_DOCUMENT");

    expect(result).toMatchObject({ model: "gemini-embedding-001", provider: "gemini" });
    expect(result.vector).toHaveLength(3072);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1beta/models/gemini-embedding-001:embedContent");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-key");
    expect(JSON.parse(String(init.body))).toMatchObject({
      taskType: "RETRIEVAL_DOCUMENT",
      outputDimensionality: 3072,
      content: { parts: [{ text: "example content" }] },
    });
  });

  it("rejects a response with the wrong vector dimension", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ embedding: { values: [0.1, 0.2] } }), { status: 200 })));
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });
    await expect(provider.embed("example query", undefined, "RETRIEVAL_QUERY")).rejects.toThrow("invalid embedding vector");
  });
});
