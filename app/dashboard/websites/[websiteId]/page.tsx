import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { WebsiteActions } from "./website-actions";
import { WebsiteLive } from "./website-live";
import { createWidgetToken } from "@/lib/widget/token";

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
  const embedCode = `<script src="${process.env.NEXT_PUBLIC_APP_URL || "https://your-app.example.com"}/widget.js" data-website-id="${website.id}" data-token="${widgetToken}" defer></script>`;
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
      <WebsiteLive initial={{ id: website.id, name: website.name, url: website.url, status: website.status, lastCrawledAt: website.lastCrawledAt?.toISOString() || null, counts: website._count, crawlJobs: website.crawlJobs.map((job) => ({ ...job, createdAt: job.createdAt.toISOString(), completedAt: job.completedAt?.toISOString() || null })) }} />
      <div className="stats-grid">
        <div className="stat">
          <span>Indexed chunks</span>
          <strong>{website._count.documents}</strong>
        </div>
        <div className="stat">
          <span>Conversations</span>
          <strong>{website._count.conversations}</strong>
        </div>
        <div className="stat">
          <span>Latest status</span>
          <strong className="small-value">{website.status}</strong>
        </div>
      </div>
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
      <section className="panel">
        <div className="panel-head">
          <h2>Ingestion history</h2>
        </div>
        {website.crawlJobs.length ? (
          <div className="table-list">
            {website.crawlJobs.map((job) => (
              <div className="row" key={job.id}>
                <span>
                  <strong>{job.status}</strong>
                  <small>
                    {job.pagesCrawled} pages crawled ·{" "}
                    {job.createdAt.toLocaleString()}
                  </small>
                </span>
                {job.errorMessage && (
                  <span className="error-text">{job.errorMessage}</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <p>
              No ingestion jobs yet. Start your first crawl to index this
              website.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
