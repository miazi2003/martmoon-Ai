import Link from "next/link";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { DashboardLive } from "./dashboard-live";

export const instant = false;

export default async function DashboardPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const websites = await prisma.website.findMany({
    where: { userId: user.id },
    select: {
      id: true,
      name: true,
      status: true,
      _count: { select: { documents: true, conversations: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  const ids = websites.map((item) => item.id);
  const [documents, conversations] = await Promise.all([
    prisma.document.count({ where: { websiteId: { in: ids } } }),
    prisma.conversation.count({
      where: { userId: user.id, websiteId: { in: ids } },
    }),
  ]);
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">OVERVIEW</p>
          <h1>Good to see you, {user.name || user.email.split("@")[0]}</h1>
          <p className="muted">
            Keep your website knowledge fresh and ready for visitors.
          </p>
        </div>
        <Link href="/dashboard/websites" className="button">
          Add website
        </Link>
      </header>
      <DashboardLive initialStats={{ websites: websites.length, documents, conversations, messages: 0 }} initialWebsites={websites.map((site) => ({ id: site.id, name: site.name, status: site.status, documents: site._count.documents, conversations: site._count.conversations }))} />
      {/*
      <div className="stats-grid">
        <Stat label="Websites" value={websites.length} />
        <Stat label="Indexed chunks" value={documents} />
        <Stat label="Conversations" value={conversations} />
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>Your websites</h2>
          <Link href="/dashboard/websites" className="link">
            Manage all
          </Link>
        </div>
        {websites.length ? (
          <div className="table-list">
            {websites.map((site) => (
              <Link
                href={`/dashboard/websites/${site.id}`}
                className="row"
                key={site.id}
              >
                <span>
                  <strong>{site.name}</strong>
                  <small>
                    {site._count.documents} chunks · {site._count.conversations}{" "}
                    conversations
                  </small>
                </span>
                <span className={`status ${site.status.toLowerCase()}`}>
                  {site.status}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <Empty
            title="No websites yet"
            body="Add your first website to start building its knowledge base."
            href="/dashboard/websites"
          />
        )}
      </section> */}
    </>
  );
}
