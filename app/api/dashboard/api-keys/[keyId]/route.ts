import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { sameOriginMutation } from "@/lib/security/same-origin";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ keyId: string }> },
) {
  if (!sameOriginMutation(_request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { keyId } = await params;
  const result = await prisma.apiKey.updateMany({
    where: { id: keyId, userId: user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count
    ? Response.json({ ok: true })
    : Response.json(
        { error: "API key not found or already revoked" },
        { status: 404 },
      );
}
