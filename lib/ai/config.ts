import { AIConfigurationError } from "./errors";
import net from "node:net";

export type AIChatProviderName = "gemini" | "freellmapi";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value)
    throw new AIConfigurationError(
      `Missing required AI configuration: ${name}`,
    );
  return value;
}

function freeLlmBaseUrl() {
  const value = process.env.FREELLMAPI_BASE_URL?.trim() || "https://freellmapi.co/v1";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AIConfigurationError("FREELLMAPI_BASE_URL must be an absolute HTTP(S) URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new AIConfigurationError("FREELLMAPI_BASE_URL must use HTTP or HTTPS");
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const ipv4Loopback = net.isIP(hostname) === 4 && hostname.startsWith("127.");
  const localHost = hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "::1" || ipv4Loopback;
  if (process.env.NODE_ENV === "production" && (url.protocol !== "https:" || localHost))
    throw new AIConfigurationError("FREELLMAPI_BASE_URL must be an externally reachable HTTPS endpoint in production");
  return value.replace(/\/$/, "");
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
    baseUrl: freeLlmBaseUrl(),
    model: process.env.FREELLMAPI_CHAT_MODEL?.trim() || "auto",
  };
}

export function getEmbeddingConfig() {
  return {
    apiKey: required("FREELLMAPI_API_KEY"),
    baseUrl: freeLlmBaseUrl(),
    model: required("AI_EMBEDDING_MODEL"),
  };
}
