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

  async embed(text: string): Promise<EmbeddingResponse> {
    const response = await fetchWithTimeout(
      `${this.baseUrl}/embeddings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ model: this.model, input: text }),
      },
      this.name,
    );
    const payload = (await response.json()) as EmbeddingPayload;
    const candidate = payload.data?.[0]?.embedding;
    return {
      vector: validateEmbeddingVector(candidate),
      model: payload.model || this.model,
      provider: this.name,
    };
  }
}
