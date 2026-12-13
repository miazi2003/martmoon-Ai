import { getChatProviderName } from "../config";
import type { ChatProvider } from "../types";
import { FreeLLMAPIChatProvider } from "./freellmapi-chat";
import { GeminiChatProvider } from "./gemini-chat";

export function createChatProvider(): ChatProvider {
  return getChatProviderName() === "freellmapi"
    ? new FreeLLMAPIChatProvider()
    : new GeminiChatProvider();
}
