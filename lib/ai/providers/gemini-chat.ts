import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { getGeminiConfig } from "../config";
import { AIProviderError, classifyProviderError } from "../errors";
import type { ChatProvider, ChatRequest, ChatResponse } from "../types";

export class GeminiChatProvider implements ChatProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly client: ChatGoogleGenerativeAI;

  constructor(config = getGeminiConfig()) {
    this.model = config.model;
    this.client = new ChatGoogleGenerativeAI({
      apiKey: config.apiKey,
      model: config.model,
      maxRetries: 0,
      temperature: 0.2,
    });
  }

  async complete(request: ChatRequest): Promise<ChatResponse> {
    try {
      const result = await this.client.invoke(
        request.messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        request.signal ? { signal: request.signal } : undefined,
      );
      const content =
        typeof result.content === "string"
          ? result.content
          : result.content
              .map((part) => (typeof part === "string" ? part : ""))
              .join("");
      return { content, model: this.model, provider: this.name };
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      const details = classifyProviderError(error);
      throw new AIProviderError(
        "Gemini chat request failed",
        this.name,
        details.httpStatus,
        { cause: error },
        { providerCode: details.providerCode, providerStatus: details.providerStatus },
      );
    }
  }
}
