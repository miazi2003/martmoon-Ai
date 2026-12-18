import { getEmbeddingConfig } from "../config";
import { AIProviderError } from "../errors";
import { fetchWithTimeout } from "../http";
import type { EmbeddingProvider, EmbeddingResponse } from "../types";

type EmbeddingPayload = {
  model?: string;
  data?: Array<{ embedding?: unknown }>;
};

export function validateEmbeddingVector(
  value: unknown,
  expectedDimensions?: number,
): number[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((item) => typeof item !== "number" || !Number.isFinite(item))
  ) {
    throw new AIProviderError(
      "Embedding provider returned an invalid vector",
      "freellmapi",
    );
  }
  if (expectedDimensions !== undefined && value.length !== expectedDimensions) {
    throw new AIProviderError(
      "Embedding provider returned an unexpected vector dimension",
      "freellmapi",
    );
  }
  return value;
}

export class FreeLLMAPIEmbeddingProvider implements EmbeddingProvider {
  readonly name = "freellmapi";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config = getEmbeddingConfig()) {
    this.model = config.model;
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl;
  }

  async embed(text: string, signal?: AbortSignal): Promise<EmbeddingResponse> {
    const response = await fetchWithTimeout(
      `${this.baseUrl}/embeddings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ model: this.model, input: text }),
        signal,
      },
      this.name,
    );
    let payload: EmbeddingPayload;
    try {
      payload = (await response.json()) as EmbeddingPayload;
    } catch (cause) {
      const error = new AIProviderError("Embedding provider returned invalid JSON", this.name, undefined, { cause });
      error.category = "invalid_response";
      error.safeCode = "INVALID_JSON";
      throw error;
    }
    const candidate = payload.data?.[0]?.embedding;
    if (candidate === undefined) {
      const error = new AIProviderError("Embedding provider returned no vector", this.name);
      error.category = "invalid_response";
      error.safeCode = "MISSING_VECTOR";
      throw error;
    }
    let vector: number[];
    try {
      vector = validateEmbeddingVector(candidate);
    } catch (cause) {
      const error = new AIProviderError("Embedding provider returned an invalid vector", this.name, undefined, { cause });
      error.category = "validation";
      error.safeCode = "INVALID_VECTOR";
      throw error;
    }
    return {
      vector,
      model: payload.model || this.model,
      provider: this.name,
    };
  }
}
