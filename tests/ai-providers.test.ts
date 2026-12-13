import { describe, expect, it } from "vitest";
import { getChatProviderName } from "../lib/ai/config";
import { AIConfigurationError, AIProviderError } from "../lib/ai/errors";
import { validateEmbeddingVector } from "../lib/ai/embeddings/freellmapi";
import { chunkText, extractContent } from "../lib/ingestion/content";
import { assertSafeUrl } from "../lib/ingestion/url-safety";

describe("AI provider configuration", () => {
  it("defaults chat provider to Gemini", () => {
    const original = process.env.AI_CHAT_PROVIDER;
    delete process.env.AI_CHAT_PROVIDER;
    expect(getChatProviderName()).toBe("gemini");
    if (original) process.env.AI_CHAT_PROVIDER = original;
  });
  it("rejects unknown chat provider", () => {
    process.env.AI_CHAT_PROVIDER = "unknown";
    expect(() => getChatProviderName()).toThrow(AIConfigurationError);
    delete process.env.AI_CHAT_PROVIDER;
  });
  it("does not include credentials in provider errors", () =>
    expect(new AIProviderError("request failed", "test").message).not.toContain(
      "Bearer",
    ));
});

describe("embedding validation", () => {
  it("accepts finite numeric vectors", () =>
    expect(validateEmbeddingVector([0.1, -0.2])).toEqual([0.1, -0.2]));
  it("rejects invalid values and dimensions", () => {
    expect(() => validateEmbeddingVector([0.1, Number.NaN])).toThrow(
      AIProviderError,
    );
    expect(() => validateEmbeddingVector([1, 2], 3)).toThrow(AIProviderError);
  });
  it("enforces the configured fixed dimension", () =>
    expect(validateEmbeddingVector([1, 2, 3], 3)).toEqual([1, 2, 3]));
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
