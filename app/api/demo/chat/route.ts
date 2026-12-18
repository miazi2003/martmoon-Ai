import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../../../../lib/db";
import { answerWebsiteQuestionForTenant } from "../../../../lib/chat/service";
import { allowWidgetRequest } from "../../../../lib/widget/rate-limit";

const requestSchema = z.object({
  question: z.string().trim().min(1).max(2_000),
  conversationId: z.string().trim().min(1).max(100).optional(),
});

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    return Response.json({ error: "Invalid request origin" }, { status: 403 });

  const websiteId = process.env.PORTFOLIO_DEMO_WEBSITE_ID?.trim();
  const userId = process.env.PORTFOLIO_DEMO_USER_ID?.trim();
  if (!websiteId || !userId)
    return Response.json({ error: "Demo chat is not configured" }, { status: 503 });

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Enter a question to continue" }, { status: 400 });

  const remoteAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rateKey = createHash("sha256").update(remoteAddress).digest("hex");
  if (!allowWidgetRequest(`portfolio-demo:${websiteId}:${rateKey}`))
    return Response.json({ error: "Too many requests" }, { status: 429 });

  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId },
    select: { id: true },
  });
  if (!website)
    return Response.json({ error: "Demo chat is not available" }, { status: 503 });

  try {
    const result = await answerWebsiteQuestionForTenant(
      userId,
      websiteId,
      parsed.data.question,
      parsed.data.conversationId,
      { requestId: `portfolio-demo-${randomUUID()}`, source: "WIDGET" },
    );
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "Usage quota exhausted" ? 429 : message === "Request already processed" ? 409 : 503;
    return Response.json({ error: status === 429 ? "Demo request limit reached" : "Demo chat is temporarily unavailable" }, { status });
  }
}
