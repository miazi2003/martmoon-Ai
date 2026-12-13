import assert from "node:assert/strict";
import test from "node:test";
import { getChatProviderName } from "../lib/ai/config";
import { AIConfigurationError, AIProviderError } from "../lib/ai/errors";
import { validateEmbeddingVector } from "../lib/ai/embeddings/freellmapi";

test("defaults chat provider to Gemini", () => {
  const original = process.env.AI_CHAT_PROVIDER;
  delete process.env.AI_CHAT_PROVIDER;
  assert.equal(getChatProviderName(), "gemini");
  if (original) process.env.AI_CHAT_PROVIDER = original;
});

test("rejects unknown chat provider", () => {
  const original = process.env.AI_CHAT_PROVIDER;
  process.env.AI_CHAT_PROVIDER = "unknown";
  assert.throws(() => getChatProviderName(), AIConfigurationError);
  if (original) process.env.AI_CHAT_PROVIDER = original; else delete process.env.AI_CHAT_PROVIDER;
});

test("provider errors do not include credentials", () => {
  const error = new AIProviderError("request failed", "test");
  assert.equal(error.message.includes("Bearer"), false);
  assert.equal(error.provider, "test");
});

test("embedding responses must contain finite numeric values", () => {
  assert.deepEqual(validateEmbeddingVector([0.1, -0.2]), [0.1, -0.2]);
  assert.throws(() => validateEmbeddingVector([0.1, Number.NaN]), AIProviderError);
});

test("embedding dimensions remain fixed once configured", () => {
  assert.deepEqual(validateEmbeddingVector([1, 2, 3], 3), [1, 2, 3]);
  assert.throws(() => validateEmbeddingVector([1, 2], 3), AIProviderError);
});
