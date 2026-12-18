import { afterEach, describe, expect, it, vi } from "vitest";
import { getEmbeddingConfig } from "../lib/ai/config";

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  FREELLMAPI_API_KEY: process.env.FREELLMAPI_API_KEY,
  FREELLMAPI_BASE_URL: process.env.FREELLMAPI_BASE_URL,
  AI_EMBEDDING_MODEL: process.env.AI_EMBEDDING_MODEL,
};

describe("FreeLLMAPI deployment configuration", () => {
  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.unstubAllEnvs();
  });

  it("rejects a local gateway in production without changing the embedding model", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FREELLMAPI_API_KEY", "test-only-key");
    vi.stubEnv("FREELLMAPI_BASE_URL", "http://127.0.0.1:31415/v1");
    vi.stubEnv("AI_EMBEDDING_MODEL", "gemini-embedding-001");
    expect(() => getEmbeddingConfig()).toThrow("externally reachable HTTPS endpoint");
  });

  it("keeps the configured external endpoint and embedding model", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FREELLMAPI_API_KEY", "test-only-key");
    vi.stubEnv("FREELLMAPI_BASE_URL", "https://provider.example.test/v1/");
    vi.stubEnv("AI_EMBEDDING_MODEL", "gemini-embedding-001");
    expect(getEmbeddingConfig()).toMatchObject({
      baseUrl: "https://provider.example.test/v1",
      model: "gemini-embedding-001",
    });
  });
});
