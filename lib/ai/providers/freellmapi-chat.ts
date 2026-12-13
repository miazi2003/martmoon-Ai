import { getFreeLLMAPIConfig } from "../config";
import { AIProviderError } from "../errors";
import { fetchWithTimeout } from "../http";
import type { ChatProvider, ChatRequest, ChatResponse } from "../types";

type FreeLLMAPIResponse = {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

export class FreeLLMAPIChatProvider implements ChatProvider {
  readonly name = "freellmapi";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config = getFreeLLMAPIConfig()) {
    this.model = config.model;
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl;
  }

  async complete(request: ChatRequest): Promise<ChatResponse> {
    const response = await fetchWithTimeout(
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: request.messages,
          temperature: request.temperature,
          max_tokens: request.maxTokens,
        }),
        signal: request.signal,
      },
      this.name,
    );
    const payload = (await response.json()) as FreeLLMAPIResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content)
      throw new AIProviderError(
        "FreeLLMAPI returned no assistant content",
        this.name,
      );
    return {
      content,
      model: payload.model || this.model,
      provider: this.name,
      usage: payload.usage
        ? {
            inputTokens: payload.usage.prompt_tokens,
            outputTokens: payload.usage.completion_tokens,
            totalTokens: payload.usage.total_tokens,
          }
        : undefined,
    };
  }
}
