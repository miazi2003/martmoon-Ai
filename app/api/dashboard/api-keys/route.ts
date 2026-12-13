import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { generateApiKey } from "@/lib/security/generate-api-key";
import { sameOriginMutation } from "@/lib/security/same-origin";

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  websiteId: z.string().trim().min(1).optional(),
});
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const keys = await prisma.apiKey.findMany({
    where: { userId: user.id },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      websiteId: true,
      lastUsedAt: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  return Response.json({ keys });
}
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Invalid API key details" }, { status: 400 });
  if (
    parsed.data.websiteId &&
    !(await prisma.website.findFirst({
      where: { id: parsed.data.websiteId, userId: user.id },
      select: { id: true },
    }))
  )
    return Response.json({ error: "Website not found" }, { status: 404 });
  const generated = generateApiKey();
  const key = await prisma.apiKey.create({
    data: {
      userId: user.id,
      websiteId: parsed.data.websiteId,
      name: parsed.data.name,
      keyHash: generated.keyHash,
      keyPrefix: generated.keyPrefix,
    },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      websiteId: true,
      createdAt: true,
    },
  });
  return Response.json({ key, secret: generated.secret }, { status: 201 });
}
