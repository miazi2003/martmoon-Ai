import { prisma } from "../../../../../../lib/db";
import { getCurrentUser } from "../../../../../../lib/auth/session";
import { sameOriginMutation } from "../../../../../../lib/security/same-origin";
import { enqueueCrawlJob } from "../../../../../../lib/ingestion/enqueue";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  if (!sameOriginMutation(_request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { websiteId } = await params;
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId: user.id },
    select: { id: true },
  });
  if (!website)
    return Response.json({ error: "Website not found" }, { status: 404 });
  const { job } = await enqueueCrawlJob(websiteId);
  return Response.json({ jobId: job.id, status: job.status }, { status: 202 });
}
