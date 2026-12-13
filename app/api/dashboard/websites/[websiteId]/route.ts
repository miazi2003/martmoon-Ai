import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { sameOriginMutation } from "@/lib/security/same-origin";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  if (!sameOriginMutation(_request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { websiteId } = await params;
  const result = await prisma.website.deleteMany({
    where: { id: websiteId, userId: user.id },
  });
  return result.count
    ? Response.json({ ok: true })
    : Response.json({ error: "Website not found" }, { status: 404 });
}
