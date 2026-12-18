import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../lib/ai/embeddings/quota", () => ({ withEmbeddingQuota: (_text: string, _signal: AbortSignal | undefined, request: () => Promise<unknown>) => request() }));
import { GeminiEmbeddingProvider } from "../lib/ai/embeddings/gemini";

describe("native Gemini embeddings", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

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

  it("serializes concurrent embedding requests", async () => {
    let resolveFirst!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => { resolveFirst = resolve; });
    const success = () => new Response(JSON.stringify({ embedding: { values: Array(3072).fill(0.25) } }), { status: 200 });
    const fetchMock = vi.fn().mockReturnValueOnce(firstResponse).mockResolvedValueOnce(success());
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    const first = provider.embed("first document");
    const second = provider.embed("second document");
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledOnce();
    resolveFirst(success());
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries 429 responses after Retry-After and preserves Google's retryDelay", async () => {
    vi.useFakeTimers();
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const success = new Response(JSON.stringify({ embedding: { values: Array(3072).fill(0.1) } }), { status: 200 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { details: [{ retryDelay: "2s" }] } }), { status: 429, headers: { "Retry-After": "2" } }))
      .mockResolvedValueOnce(success);
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    const pending = provider.embed("quota-limited document");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ model: "gemini-embedding-001", provider: "gemini" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    random.mockRestore();
    vi.useRealTimers();
  });

  it("retries temporary 5xx errors with bounded exponential backoff", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const success = new Response(JSON.stringify({ embedding: { values: Array(3072).fill(0.1) } }), { status: 200 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(new Response("{}", { status: 500 }))
      .mockResolvedValueOnce(success);
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    const pending = provider.embed("temporary error document");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toMatchObject({ model: "gemini-embedding-001" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("returns long server retry hints to the durable job retry scheduler", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { details: [{ retryDelay: "30s" }] } }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    await expect(provider.embed("rate-limited document")).rejects.toMatchObject({ status: 429, retryAfterMs: 30_000 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("records safe quota category evidence from Gemini without logging provider messages", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: {
      status: "RESOURCE_EXHAUSTED",
      message: "Quota exceeded for GenerateContentInputTokensPerModelPerMinute",
      details: [{ retryDelay: "30s" }],
    } }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key", model: "gemini-embedding-001", dimensions: 3072 });

    await expect(provider.embed("rate-limited document")).rejects.toMatchObject({
      status: 429,
      providerStatus: "RESOURCE_EXHAUSTED",
      quotaCategory: "tokens_per_minute",
    });
  });
});
