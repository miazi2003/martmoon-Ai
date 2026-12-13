import { z } from "zod";
import { createHash } from "node:crypto";
import { answerWebsiteQuestion } from "@/lib/chat/service";
import { allowRequest } from "@/lib/widget/rate-limit";

const requestSchema = z.object({
  question: z.string().trim().min(1).max(2_000),
  conversationId: z.string().trim().min(1).max(100).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { websiteId } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success)
    return Response.json(
      { error: "Question is required and must be at most 2000 characters" },
      { status: 400 },
    );
  const rateKey = request.headers.get("x-api-key") ? createHash("sha256").update(request.headers.get("x-api-key")!).digest("hex") : request.headers.get("x-forwarded-for") || "unknown";
  if (!allowRequest(`direct-api:${rateKey}`)) return Response.json({ error: "Too many requests" }, { status: 429 });
  try {
    const result = await answerWebsiteQuestion({
      apiKey: request.headers.get("x-api-key"),
      websiteId,
      requestId: request.headers.get("x-request-id") || undefined,
      ...parsed.data,
    });
    return Response.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Chat request failed";
    const status =
      message === "Unauthorized"
        ? 401
        : message === "Conversation not found"
          ? 404
          : message.includes("Question")
            ? 400
            : message === "Usage quota exhausted"
              ? 429
              : message === "Request already processed"
                ? 409
                : message === "Chat provider unavailable"
                  ? 503
                  : 500;
    return Response.json(
      {
        error:
          message === "Unauthorized"
            ? message
            : message === "Conversation not found"
              ? message
              : status === 400
                ? message
                : "Chat request failed",
      },
      { status },
    );
  }
}
