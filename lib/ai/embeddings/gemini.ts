import { getEmbeddingConfig } from "../config";
import { AIProviderError } from "../errors";
import { fetchWithTimeout } from "../http";
import type { EmbeddingProvider, EmbeddingResponse, EmbeddingTaskType } from "../types";

const EMBEDDING_DIMENSIONS = 3072;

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
    const response = await fetchWithTimeout(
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
    );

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
