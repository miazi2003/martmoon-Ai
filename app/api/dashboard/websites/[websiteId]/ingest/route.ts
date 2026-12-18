import { prisma } from "../../../../../../lib/db";
import { getCurrentUser } from "../../../../../../lib/auth/session";
import { sameOriginMutation } from "../../../../../../lib/security/same-origin";
import { enqueueCrawlJob } from "../../../../../../lib/ingestion/enqueue";
import { getDatabaseDiagnostics } from "../../../../../../lib/db-diagnostics";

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
  try {
    const databaseDiagnostics = await getDatabaseDiagnostics();
    console.info(JSON.stringify({ event: "ingestion_enqueue", ...databaseDiagnostics, jobId: job.id, status: job.status }));
  } catch (error) {
    console.warn(JSON.stringify({ event: "ingestion_enqueue_diagnostics_failed", errorName: error instanceof Error ? error.name : "UnknownError" }));
  }
  return Response.json({ jobId: job.id, status: job.status }, { status: 202 });
}
