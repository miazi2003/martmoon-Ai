import { AIConfigurationError } from "./errors";

export type AIChatProviderName = "gemini" | "freellmapi";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value)
    throw new AIConfigurationError(
      `Missing required AI configuration: ${name}`,
    );
  return value;
}

export function getChatProviderName(): AIChatProviderName {
  const value = (process.env.AI_CHAT_PROVIDER ?? "gemini").trim().toLowerCase();
  if (value !== "gemini" && value !== "freellmapi") {
    throw new AIConfigurationError(
      "AI_CHAT_PROVIDER must be either gemini or freellmapi",
    );
  }
  return value;
}

export function getGeminiConfig() {
  return {
    apiKey: required("GOOGLE_API_KEY"),
    model: process.env.AI_CHAT_MODEL?.trim() || "gemini-3.5-flash-lite",
  };
}

export function getFreeLLMAPIConfig() {
  return {
    apiKey: required("FREELLMAPI_API_KEY"),
    baseUrl: (
      process.env.FREELLMAPI_BASE_URL?.trim() || "https://freellmapi.co/v1"
    ).replace(/\/$/, ""),
    model: process.env.FREELLMAPI_CHAT_MODEL?.trim() || "auto",
  };
}

export function getEmbeddingConfig() {
  return {
    apiKey: required("FREELLMAPI_API_KEY"),
    baseUrl: (
      process.env.FREELLMAPI_BASE_URL?.trim() || "https://freellmapi.co/v1"
    ).replace(/\/$/, ""),
    model: required("AI_EMBEDDING_MODEL"),
  };
}
