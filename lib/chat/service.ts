import { prisma } from "../db";
import { authenticateApiKey } from "../security/api-key";
import { createChatProvider } from "../ai/providers";
import type { ChatMessage } from "../ai/types";
import {
  buildRetrievedContext,
  getRetrievedSourceUrls,
  retrieveRelevantChunks,
  selectRetrievedChunksForContext,
} from "../rag/retrieval";
import { finalizeUsage, reserveUsage } from "../usage/service";
import { logChatDiagnostic } from "../observability/diagnostics";

const MAX_ANSWER_CHARACTERS = 8_000;
const CHAT_TIMEOUT_MS = 30_000;
export type ChatInput = {
  apiKey: string | null;
  websiteId: string;
  question: string;
  conversationId?: string;
  requestId?: string;
};
export type ChatResult = {
  conversationId: string;
  answer: string;
  sources: string[];
  model: string;
  provider: string;
};

export async function answerWebsiteQuestion(
  input: ChatInput,
): Promise<ChatResult> {
  const key = await authenticateApiKey(input.apiKey);
  if (!key || key.websiteId !== input.websiteId)
    throw new Error("Unauthorized");
  return answerForTenant(
    key.userId,
    input.websiteId,
    input.question,
    input.conversationId,
    { requestId: input.requestId, source: "DIRECT_API", apiKeyId: key.id },
  );
}
export async function answerWebsiteQuestionForTenant(
  userId: string,
  websiteId: string,
  question: string,
  conversationId?: string,
  options?: { requestId?: string; source?: "WIDGET"; apiKeyId?: null },
): Promise<ChatResult> {
  return answerForTenant(userId, websiteId, question, conversationId, {
    requestId: options?.requestId,
    source: options?.source || "WIDGET",
    apiKeyId: null,
  });
}

async function answerForTenant(
  userId: string,
  websiteId: string,
  questionInput: string,
  existingConversationId: string | undefined,
  options: {
    requestId?: string;
    source: "DIRECT_API" | "WIDGET";
    apiKeyId: string | null;
  },
) {
  const question = questionInput.trim();
  if (!question || question.length > 2_000)
    throw new Error("Question must be between 1 and 2000 characters");
  const requestId =
    options.requestId ||
    `${options.source.toLowerCase()}-${crypto.randomUUID()}`;
  let reservation;
  try {
    reservation = await reserveUsage({
      requestId,
      userId,
      websiteId,
      apiKeyId: options.apiKeyId,
      source: options.source,
    });
  } catch (error) {
    logChatDiagnostic("usage_reservation", requestId, error);
    throw error;
  }
  if (!reservation.accepted)
    throw new Error(
      reservation.duplicate
        ? "Request already processed"
        : "Usage quota exhausted",
    );
  let conversationId = existingConversationId;
  let history: ChatMessage[] = [];
  let responsePersisted = false;
  try {
    try {
      if (conversationId) {
        const conversation = await prisma.conversation.findFirst({
          where: { id: conversationId, websiteId, userId },
          include: { messages: { orderBy: { createdAt: "asc" }, take: 12 } },
        });
        if (!conversation) throw new Error("Conversation not found");
        history = conversation.messages.map((message) => ({
          role: message.role.toLowerCase() as ChatMessage["role"],
          content: message.content,
        }));
      } else {
        const conversation = await prisma.conversation.create({
          data: { websiteId, userId, sessionId: crypto.randomUUID() },
        });
        conversationId = conversation.id;
      }
    } catch (error) {
      logChatDiagnostic("conversation", requestId, error);
      throw error;
    }
    let chunks;
    try {
      chunks = await retrieveRelevantChunks(userId, websiteId, question, {
        requestId,
      });
    } catch (error) {
      logChatDiagnostic("retrieval", requestId, error);
      throw error;
    }
    const contextChunks = selectRetrievedChunksForContext(chunks);
    const context = buildRetrievedContext(contextChunks);
    const sources = getRetrievedSourceUrls(contextChunks);
    const system = [
      "You answer questions for a website visitor.",
      "Use only the supplied website context to answer.",
      "Do not invent, infer, or rely on outside knowledge.",
      "If the context does not contain the answer, say that the information is unavailable on this website.",
      "Keep the answer concise and truthful.",
      `Website context:\n${context || "No relevant website context was found."}`,
    ].join("\n\n");
    let provider: ReturnType<typeof createChatProvider> | null = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
    let response;
    try {
      provider = createChatProvider();
      response = await provider.complete({
        messages: [
          { role: "system", content: system },
          ...history,
          { role: "user", content: question },
        ],
        temperature: 0.1,
        maxTokens: 900,
        signal: controller.signal,
      });
    } catch (error) {
      logChatDiagnostic("chat_provider", requestId, error, {
        provider: provider?.name,
        model: provider?.model,
      });
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    const answer = response.content.trim().slice(0, MAX_ANSWER_CHARACTERS);
    if (!answer) throw new Error("Chat provider returned an empty answer");
    try {
      await prisma.message.createMany({
        data: [
          { conversationId, role: "USER", content: question },
          {
            conversationId,
            role: "ASSISTANT",
            content: answer,
            model: response.model,
            tokenCount: response.usage?.totalTokens,
          },
        ],
      });
      responsePersisted = true;
    } catch (error) {
      logChatDiagnostic("message_persistence", requestId, error);
      throw error;
    }
    try {
      await finalizeUsage(requestId, {
        status: "SUCCESS",
        provider: response.provider,
        model: response.model,
        inputTokens: response.usage?.inputTokens,
        outputTokens: response.usage?.outputTokens,
      });
    } catch (error) {
      logChatDiagnostic("usage_finalization", requestId, error);
      throw error;
    }
    return {
      conversationId,
      answer,
      sources,
      model: response.model,
      provider: response.provider,
    };
  } catch (error) {
    if (!responsePersisted) {
      try {
        await finalizeUsage(requestId, {
          status: "FAILED",
          failureCode: error instanceof Error ? error.message.slice(0, 80) : "processing_failed",
        });
      } catch (finalizationError) {
        logChatDiagnostic("usage_finalization", requestId, finalizationError);
      }
    } else {
      logChatDiagnostic("usage_finalization", requestId, error, {
        note: "response persisted; failure finalization skipped",
      });
    }
    throw error;
  }
}
