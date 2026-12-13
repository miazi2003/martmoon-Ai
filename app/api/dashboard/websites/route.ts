import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { websiteSchema } from "@/lib/auth/validation";
import { assertSafeUrl } from "@/lib/ingestion/url-safety";
import { sameOriginMutation } from "@/lib/security/same-origin";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const websites = await prisma.website.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { documents: true, conversations: true } },
      crawlJobs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  return Response.json({ websites });
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = websiteSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return Response.json(
      { error: "Enter a valid website name and URL" },
      { status: 400 },
    );
  let normalizedUrl: URL;
  try {
    normalizedUrl = await assertSafeUrl(parsed.data.url);
  } catch {
    return Response.json(
      { error: "That website URL is not safe to crawl" },
      { status: 400 },
    );
  }
  try {
    const website = await prisma.website.create({
      data: {
        userId: user.id,
        name: parsed.data.name,
        url: normalizedUrl.toString(),
        normalizedUrl: normalizedUrl.origin,
      },
    });
    return Response.json({ website }, { status: 201 });
  } catch {
    return Response.json(
      { error: "Unable to add that website" },
      { status: 409 },
    );
  }
}
