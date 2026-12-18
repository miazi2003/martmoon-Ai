import { afterEach, describe, expect, it, vi } from "vitest";
import { getEmbeddingConfig } from "../lib/ai/config";

const originalEnvironment = { GOOGLE_API_KEY: process.env.GOOGLE_API_KEY };

describe("Gemini embedding configuration", () => {
  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.unstubAllEnvs();
  });

  it("requires only Google's key and fixes the Gemini model/dimension contract", () => {
    vi.stubEnv("GOOGLE_API_KEY", "test-only-key");
    expect(getEmbeddingConfig()).toEqual({
      apiKey: "test-only-key",
      model: "gemini-embedding-001",
      dimensions: 3072,
    });
  });

  it("fails clearly when the shared Google key is missing", () => {
    vi.stubEnv("GOOGLE_API_KEY", "");
    expect(() => getEmbeddingConfig()).toThrow("GOOGLE_API_KEY");
  });
});
