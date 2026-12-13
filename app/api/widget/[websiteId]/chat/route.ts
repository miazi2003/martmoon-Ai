import { z } from "zod";
import { prisma } from "@/lib/db";
import { answerWebsiteQuestionForTenant } from "@/lib/chat/service";
import { originAllowed } from "@/lib/widget/origin";
import { verifyWidgetToken } from "@/lib/widget/token";
import { allowWidgetRequest } from "@/lib/widget/rate-limit";

const schema = z.object({
  question: z.string().trim().min(1).max(2_000),
  conversationId: z.string().trim().min(1).max(100).optional(),
  requestId: z
    .string()
    .regex(/^[A-Za-z0-9._:-]{8,200}$/)
    .optional(),
});
function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin || "null",
    "Access-Control-Allow-Headers": "content-type, x-widget-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}
export async function OPTIONS(request: Request) {
  return new Response(null, {
    status: 204,
    headers: cors(request.headers.get("origin")),
  });
}
export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { websiteId } = await params;
  const headers = cors(request.headers.get("origin"));
  const website = await prisma.website.findUnique({
    where: { id: websiteId },
    select: { id: true, userId: true, url: true },
  });
  const token = verifyWidgetToken(
    request.headers.get("x-widget-token"),
    websiteId,
  );
  if (
    !website ||
    !token ||
    token.userId !== website.userId ||
    !originAllowed(request, website.url)
  )
    return Response.json(
      { error: "Widget authentication failed" },
      { status: 403, headers },
    );
  if (
    !allowWidgetRequest(
      `${websiteId}:${request.headers.get("x-forwarded-for") || "unknown"}`,
    )
  )
    return Response.json(
      { error: "Too many requests" },
      { status: 429, headers },
    );
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Invalid question" },
      { status: 400, headers },
    );
  try {
    return Response.json(
      await answerWebsiteQuestionForTenant(
        token.userId,
        websiteId,
        parsed.data.question,
        parsed.data.conversationId,
        { requestId: parsed.data.requestId },
      ),
      { headers },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status =
      message === "Usage quota exhausted"
        ? 429
        : message === "Request already processed"
          ? 409
          : 503;
    return Response.json(
      {
        error:
          status === 429
            ? "Usage quota exhausted"
            : status === 409
              ? "Request already processed"
              : "Unable to answer right now",
      },
      { status, headers },
    );
  }
}
