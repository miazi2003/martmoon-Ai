import { getChatProviderName } from "../config";
import type { ChatProvider } from "../types";
import { GeminiChatProvider } from "./gemini-chat";

export function createChatProvider(): ChatProvider {
  getChatProviderName();
  return new GeminiChatProvider();
}
