import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { WebsiteManager } from "./website-manager";
import { WebsitesLive } from "./websites-live";

export const instant = false;

export default async function WebsitesPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const websites = await prisma.website.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { documents: true, conversations: true } } },
  });
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">KNOWLEDGE BASES</p>
          <h1>Websites</h1>
          <p className="muted">
            Connect and index the sites your assistant should understand.
          </p>
        </div>
      </header>
      <WebsiteManager />
      <WebsitesLive initial={websites.map((site) => ({ ...site, documents: site._count.documents, conversations: site._count.conversations }))} />
      {/* {websites.length ? (
        <div className="cards-grid">
          {websites.map((site) => (
            <Link
              href={`/dashboard/websites/${site.id}`}
              className="site-card"
              key={site.id}
            >
              <div className="site-card-top">
                <span className="site-icon">↗</span>
                <span className={`status ${site.status.toLowerCase()}`}>
                  {site.status}
                </span>
              </div>
              <h2>{site.name}</h2>
              <p>{site.url}</p>
              <div className="site-meta">
                <span>{site._count.documents} chunks</span>
                <span>{site._count.conversations} chats</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel">
          <div className="empty">
            <h3>Your knowledge base is empty</h3>
            <p>Add a website above to begin indexing content.</p>
          </div>
        </div>
      )} */}
    </>
  );
}
