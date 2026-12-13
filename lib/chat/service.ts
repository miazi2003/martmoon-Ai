import { prisma } from "../db";
import { authenticateApiKey } from "../security/api-key";
import { createChatProvider } from "../ai/providers";
import type { ChatMessage } from "../ai/types";
import { buildRetrievedContext, retrieveRelevantChunks } from "../rag/retrieval";

const MAX_ANSWER_CHARACTERS = 8_000;
const CHAT_TIMEOUT_MS = 30_000;

export type ChatInput = { apiKey: string | null; websiteId: string; question: string; conversationId?: string };
export type ChatResult = { conversationId: string; answer: string; sources: string[]; model: string; provider: string };

export async function answerWebsiteQuestion(input: ChatInput): Promise<ChatResult> {
  const key = await authenticateApiKey(input.apiKey);
  if (!key || key.websiteId !== input.websiteId) throw new Error("Unauthorized");
  return answerForTenant(key.userId, input.websiteId, input.question, input.conversationId);
}

export async function answerWebsiteQuestionForTenant(userId: string, websiteId: string, questionInput: string, conversationId?: string): Promise<ChatResult> {
  return answerForTenant(userId, websiteId, questionInput, conversationId);
}

async function answerForTenant(userId: string, websiteId: string, questionInput: string, existingConversationId?: string): Promise<ChatResult> {
  const question = questionInput.trim();
  if (!question || question.length > 2_000) throw new Error("Question must be between 1 and 2000 characters");

  let conversationId = existingConversationId;
  let history: ChatMessage[] = [];
  if (conversationId) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: conversationId, websiteId, userId },
      include: { messages: { orderBy: { createdAt: "asc" }, take: 12 } },
    });
    if (!conversation) throw new Error("Conversation not found");
    history = conversation.messages.map((message) => ({ role: message.role.toLowerCase() as ChatMessage["role"], content: message.content }));
  } else {
    const conversation = await prisma.conversation.create({ data: { websiteId, userId, sessionId: crypto.randomUUID() } });
    conversationId = conversation.id;
  }

  const chunks = await retrieveRelevantChunks(userId, websiteId, question);
  const context = buildRetrievedContext(chunks);
  const sources = [...new Set(chunks.map((chunk) => chunk.sourceUrl))];
  const system = [
    "You answer questions for a website visitor.",
    "Use only the supplied website context to answer.",
    "Do not invent, infer, or rely on outside knowledge.",
    "If the context does not contain the answer, say that the information is unavailable on this website.",
    "Keep the answer concise and truthful.",
    `Website context:\n${context || "No relevant website context was found."}`,
  ].join("\n\n");
  const provider = createChatProvider();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  let response;
  try {
    response = await provider.complete({ messages: [{ role: "system", content: system }, ...history, { role: "user", content: question }], temperature: 0.1, maxTokens: 900, signal: controller.signal });
  } catch { throw new Error("Chat provider unavailable"); } finally { clearTimeout(timeout); }
  const answer = response.content.trim().slice(0, MAX_ANSWER_CHARACTERS);
  if (!answer) throw new Error("Chat provider returned an empty answer");
  await prisma.message.createMany({ data: [{ conversationId, role: "USER", content: question }, { conversationId, role: "ASSISTANT", content: answer, model: response.model, tokenCount: response.usage?.totalTokens }] });
  return { conversationId, answer, sources, model: response.model, provider: response.provider };
}
