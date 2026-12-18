import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { WebsiteActions } from "./website-actions";
import { WebsiteLive } from "./website-live";
import { createWidgetToken } from "@/lib/widget/token";
import { getPublicAppUrl } from "@/lib/app-url";

export const instant = false;

export default async function WebsiteDetail({
  params,
}: {
  params: Promise<{ websiteId: string }>;
}) {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const { websiteId } = await params;
  const website = await prisma.website.findFirst({
    where: { id: websiteId, userId: user.id },
    include: {
      _count: { select: { documents: true, conversations: true } },
      crawlJobs: { orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
  if (!website) notFound();
  const widgetToken = createWidgetToken(website.id, user.id);
  const embedCode = `<script src="${getPublicAppUrl()}/widget.js" data-website-id="${website.id}" data-token="${widgetToken}" defer></script>`;
  return (
    <>
      <Link href="/dashboard/websites" className="back">
        ← All websites
      </Link>
      <header className="page-header">
        <div>
          <p className="eyebrow">WEBSITE</p>
          <h1>{website.name}</h1>
          <p className="muted">{website.url}</p>
        </div>
        <WebsiteActions websiteId={website.id} />
      </header>
      <WebsiteLive initial={{ id: website.id, name: website.name, url: website.url, status: website.status, lastCrawledAt: website.lastCrawledAt?.toISOString() || null, counts: website._count, crawlJobs: website.crawlJobs.map((job) => ({ ...job, createdAt: job.createdAt.toISOString(), completedAt: job.completedAt?.toISOString() || null })) }}>
      <section className="panel install">
        <div className="panel-head">
          <h2>Install your assistant</h2>
        </div>
        <p className="muted">
          Paste this script before the closing <code>&lt;/body&gt;</code> tag on{" "}
          {website.url}. The token is restricted to this website and expires
          after 30 days.
        </p>
        <pre>
          <code>{embedCode}</code>
        </pre>
      </section>
      </WebsiteLive>
    </>
  );
}
