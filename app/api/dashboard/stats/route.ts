import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const websites = await prisma.website.findMany({
    where: { userId: user.id },
    select: { id: true },
  });
  const ids = websites.map((website) => website.id);
  const [documents, conversations, messages] = await Promise.all([
    prisma.document.count({ where: { websiteId: { in: ids } } }),
    prisma.conversation.count({
      where: { userId: user.id, websiteId: { in: ids } },
    }),
    prisma.message.count({
      where: { conversation: { userId: user.id, websiteId: { in: ids } } },
    }),
  ]);
  return Response.json({
    websites: ids.length,
    documents,
    conversations,
    messages,
  });
}
