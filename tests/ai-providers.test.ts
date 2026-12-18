import { describe, expect, it } from "vitest";
import { getChatProviderName, getGeminiConfig } from "../lib/ai/config";
import {
  AIConfigurationError,
  AIProviderError,
  classifyProviderError,
} from "../lib/ai/errors";
import { validateEmbeddingVector } from "../lib/ai/embeddings/gemini";
import { chunkText, extractContent } from "../lib/ingestion/content";
import { assertSafeUrl } from "../lib/ingestion/url-safety";

describe("AI provider configuration", () => {
  it("defaults chat provider to Gemini", () => {
    const original = process.env.AI_CHAT_PROVIDER;
    delete process.env.AI_CHAT_PROVIDER;
    expect(getChatProviderName()).toBe("gemini");
    if (original) process.env.AI_CHAT_PROVIDER = original;
  });
  it("defaults Gemini chat to the supported Flash-Lite model", () => {
    const original = process.env.AI_CHAT_MODEL;
    const originalKey = process.env.GOOGLE_API_KEY;
    delete process.env.AI_CHAT_MODEL;
    process.env.GOOGLE_API_KEY = "test-key";
    expect(getGeminiConfig().model).toBe("gemini-3.5-flash-lite");
    if (original) process.env.AI_CHAT_MODEL = original;
    else delete process.env.AI_CHAT_MODEL;
    if (originalKey) process.env.GOOGLE_API_KEY = originalKey;
    else delete process.env.GOOGLE_API_KEY;
  });
  it("rejects unknown chat provider", () => {
    process.env.AI_CHAT_PROVIDER = "unknown";
    expect(() => getChatProviderName()).toThrow(AIConfigurationError);
    delete process.env.AI_CHAT_PROVIDER;
  });
  it("accepts Gemini as the only configured chat provider", () => {
    process.env.AI_CHAT_PROVIDER = "gemini";
    expect(getChatProviderName()).toBe("gemini");
  });
  it("does not include credentials in provider errors", () =>
    expect(new AIProviderError("request failed", "test").message).not.toContain(
      "Bearer",
    ));

  it("classifies safe Gemini HTTP and provider status metadata", () => {
    expect(
      classifyProviderError({
        status: "INVALID_ARGUMENT",
        code: 400,
        response: { status: 400 },
        error: { status: "INVALID_ARGUMENT" },
      }),
    ).toEqual({
      httpStatus: 400,
      providerCode: 400,
      providerStatus: "INVALID_ARGUMENT",
    });
  });

  it("does not classify arbitrary error text as status metadata", () => {
    expect(classifyProviderError(new Error("secret details"))).toEqual({
      httpStatus: undefined,
      providerCode: undefined,
      providerStatus: undefined,
    });
  });
});

describe("embedding validation", () => {
  it("rejects invalid values and dimensions", () => {
    expect(() => validateEmbeddingVector([0.1, Number.NaN])).toThrow(
      AIProviderError,
    );
    expect(() => validateEmbeddingVector([1, 2], 3)).toThrow(AIProviderError);
  });
  it("enforces exactly 3072 finite values", () => {
    expect(validateEmbeddingVector(Array(3072).fill(1))).toHaveLength(3072);
    expect(() => validateEmbeddingVector([1, 2, 3])).toThrow(AIProviderError);
  });
});

describe("content processing", () => {
  it("removes navigation and scripts from HTML", () => {
    const page = extractContent(
      "<nav>Menu</nav><main><h1>Title</h1><p>Useful content.</p><script>bad()</script></main>",
    );
    expect(page.text).not.toContain("Menu");
    expect(page.text).not.toContain("bad");
    expect(page.text).toContain("Useful content");
  });
  it("creates overlapping bounded chunks", () => {
    const chunks = chunkText(
      Array.from({ length: 30 }, (_, index) => `word${index}`).join(" "),
      10,
      2,
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].split(" ").slice(-2)).toEqual(
      chunks[1].split(" ").slice(0, 2),
    );
  });
});

describe("URL safety", () => {
  it("rejects localhost, malformed URLs, and non-HTTP schemes", async () => {
    await expect(assertSafeUrl("http://localhost/admin")).rejects.toThrow();
    await expect(assertSafeUrl("not a url")).rejects.toThrow();
    await expect(assertSafeUrl("file:///etc/passwd")).rejects.toThrow();
  });
  it("rejects private IPv4 literals", async () => {
    await expect(assertSafeUrl("http://127.0.0.1")).rejects.toThrow();
    await expect(assertSafeUrl("http://192.168.1.1")).rejects.toThrow();
  });
});
