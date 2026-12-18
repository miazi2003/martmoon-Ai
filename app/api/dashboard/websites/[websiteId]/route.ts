import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { sameOriginMutation } from "@/lib/security/same-origin";

export async function GET(_request: Request, { params }: { params: Promise<{ websiteId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { websiteId } = await params;
  const website = await prisma.website.findFirst({ where: { id: websiteId, userId: user.id }, include: { _count: { select: { documents: true, conversations: true } }, crawlJobs: { orderBy: { createdAt: "desc" }, take: 5, select: { id: true, status: true, attempts: true, maxAttempts: true, startedAt: true, completedAt: true, pagesFound: true, pagesCrawled: true, errorMessage: true, createdAt: true, updatedAt: true } } } });
  if (!website) return Response.json({ error: "Website not found" }, { status: 404 });
  return Response.json({ id: website.id, name: website.name, url: website.url, status: website.status, lastCrawledAt: website.lastCrawledAt, counts: website._count, crawlJobs: website.crawlJobs }, { headers: { "Cache-Control": "no-store" } });
}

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
