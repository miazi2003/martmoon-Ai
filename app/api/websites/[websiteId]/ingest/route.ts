import { z } from "zod";
import { prisma } from "@/lib/db";
import { authenticateApiKey } from "@/lib/security/api-key";
import { ingestWebsite } from "@/lib/ingestion/ingest";

const bodySchema = z.object({}).optional();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { websiteId } = await params;
  const auth = await authenticateApiKey(request.headers.get("x-api-key"));
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.websiteId && auth.websiteId !== websiteId)
    return Response.json({ error: "Website access denied" }, { status: 403 });
  try {
    bodySchema.parse(await request.json().catch(() => ({})));
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId: auth.userId },
    select: { id: true },
  });
  if (!website)
    return Response.json({ error: "Website not found" }, { status: 404 });
  const job = await prisma.crawlJob.create({
    data: { websiteId, status: "QUEUED" },
  });
  void ingestWebsite(websiteId, auth.userId, job.id).catch(() => undefined);
  return Response.json({ jobId: job.id, status: job.status }, { status: 202 });
}
