import { getEmbeddingConfig } from "../config";
import { AIProviderError } from "../errors";
import { fetchWithTimeout } from "../http";
import type { EmbeddingProvider, EmbeddingResponse, EmbeddingTaskType } from "../types";
import { withEmbeddingQuota } from "./quota";

const EMBEDDING_DIMENSIONS = 3072;
const EMBEDDING_TOKENS_PER_MINUTE_BUDGET = 24_000;
const TOKEN_WINDOW_MS = 60_000;
const MAX_RETRIES = 3;
const BASE_RETRY_MS = 1_000;
const MAX_BACKOFF_MS = 8_000;
const MAX_INLINE_RETRY_DELAY_MS = 8_000;

let requestQueue: Promise<void> = Promise.resolve();
const recentEmbeddingRequests: Array<{ at: number; estimatedTokens: number }> = [];

function estimateTokens(text: string) {
  return Math.max(1, Math.ceil(text.length / 3));
}

function abortReason(signal?: AbortSignal) {
  return signal?.reason ?? new DOMException("Embedding request aborted", "AbortError");
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(abortReason(signal));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Serializes this process's embedding calls and keeps a conservative rolling TPM budget. */
async function withEmbeddingRequestSlot<T>(text: string, signal: AbortSignal | undefined, request: () => Promise<T>): Promise<T> {
  const previous = requestQueue;
  let release!: () => void;
  requestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    if (signal?.aborted) throw abortReason(signal);
    const estimatedTokens = estimateTokens(text);
    while (true) {
      const cutoff = Date.now() - TOKEN_WINDOW_MS;
      while (recentEmbeddingRequests.length && recentEmbeddingRequests[0].at <= cutoff)
        recentEmbeddingRequests.shift();
      const usedTokens = recentEmbeddingRequests.reduce((sum, item) => sum + item.estimatedTokens, 0);
      if (usedTokens + estimatedTokens <= EMBEDDING_TOKENS_PER_MINUTE_BUDGET || recentEmbeddingRequests.length === 0)
        break;
      await delay(Math.max(1, recentEmbeddingRequests[0].at + TOKEN_WINDOW_MS - Date.now()), signal);
    }
    recentEmbeddingRequests.push({ at: Date.now(), estimatedTokens });
    return await request();
  } finally {
    release();
  }
}

function isRetryable(error: unknown): error is AIProviderError {
  return error instanceof AIProviderError
    && (error.status === 429 || (error.status !== undefined && error.status >= 500 && error.status <= 599));
}

type GeminiEmbeddingPayload = {
  embedding?: { values?: unknown };
};

export function validateEmbeddingVector(value: unknown, expectedDimensions = EMBEDDING_DIMENSIONS): number[] {
  if (!Array.isArray(value) || value.length !== expectedDimensions || value.some((item) => typeof item !== "number" || !Number.isFinite(item))) {
    const error = new AIProviderError("Gemini returned an invalid embedding vector", "gemini");
    error.category = "validation";
    error.safeCode = "INVALID_VECTOR";
    throw error;
  }
  return value;
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly name = "gemini";
  readonly model: string;
  readonly dimensions: number;
  private readonly apiKey: string;

  constructor(config = getEmbeddingConfig()) {
    this.model = config.model;
    this.dimensions = config.dimensions;
    this.apiKey = config.apiKey;
  }

  async embed(text: string, signal?: AbortSignal, taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT"): Promise<EmbeddingResponse> {
    let response: Response | undefined;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        response = await withEmbeddingQuota(text, signal, () =>
          withEmbeddingRequestSlot(text, signal, () => fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:embedContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": this.apiKey,
              },
              body: JSON.stringify({
                content: { parts: [{ text }] },
                taskType,
                outputDimensionality: this.dimensions,
              }),
              signal,
            },
            this.name,
          )),
        );
        break;
      } catch (error) {
        if (!isRetryable(error) || attempt === MAX_RETRIES) throw error;
        const backoffCap = Math.min(MAX_BACKOFF_MS, BASE_RETRY_MS * 2 ** attempt);
        const jitteredBackoff = Math.floor(backoffCap * (0.5 + Math.random() * 0.5));
        const waitMs = Math.max(jitteredBackoff, error.retryAfterMs ?? 0);
        if (waitMs > MAX_INLINE_RETRY_DELAY_MS) {
          error.retryAfterMs = waitMs;
          throw error;
        }
        await delay(waitMs, signal);
      }
    }

    if (!response) throw new AIProviderError("Gemini embedding request failed", this.name);

    let payload: GeminiEmbeddingPayload;
    try {
      payload = (await response.json()) as GeminiEmbeddingPayload;
    } catch (cause) {
      const error = new AIProviderError("Gemini returned invalid embedding JSON", this.name, undefined, { cause });
      error.category = "invalid_response";
      error.safeCode = "INVALID_JSON";
      throw error;
    }

    return {
      vector: validateEmbeddingVector(payload.embedding?.values, this.dimensions),
      model: this.model,
      provider: this.name,
    };
  }
}
