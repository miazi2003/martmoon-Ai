import { AIConfigurationError } from "./errors";

export type AIChatProviderName = "gemini";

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
  if (value !== "gemini") {
    throw new AIConfigurationError("AI_CHAT_PROVIDER must be gemini");
  }
  return "gemini";
}

export function getGeminiConfig() {
  return {
    apiKey: required("GOOGLE_API_KEY"),
    model: process.env.AI_CHAT_MODEL?.trim() || "gemini-3.5-flash-lite",
  };
}

export function getEmbeddingConfig() {
  return {
    apiKey: required("GOOGLE_API_KEY"),
    model: "gemini-embedding-001",
    dimensions: 3072,
  };
}
