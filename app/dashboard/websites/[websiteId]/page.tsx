import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { WebsiteActions } from "./website-actions";

export const instant = false;

export default async function WebsiteDetail({ params }: { params: Promise<{ websiteId: string }> }) {
  await connection();
  const user = await getCurrentUser(); if (!user) return null;
  const { websiteId } = await params;
  const website = await prisma.website.findFirst({ where: { id: websiteId, userId: user.id }, include: { _count: { select: { documents: true, conversations: true } }, crawlJobs: { orderBy: { createdAt: "desc" }, take: 5 } } });
  if (!website) notFound();
  return <><Link href="/dashboard/websites" className="back">← All websites</Link><header className="page-header"><div><p className="eyebrow">WEBSITE</p><h1>{website.name}</h1><p className="muted">{website.url}</p></div><WebsiteActions websiteId={website.id} /></header><div className="stats-grid"><div className="stat"><span>Indexed chunks</span><strong>{website._count.documents}</strong></div><div className="stat"><span>Conversations</span><strong>{website._count.conversations}</strong></div><div className="stat"><span>Latest status</span><strong className="small-value">{website.status}</strong></div></div><section className="panel"><div className="panel-head"><h2>Ingestion history</h2></div>{website.crawlJobs.length ? <div className="table-list">{website.crawlJobs.map((job) => <div className="row" key={job.id}><span><strong>{job.status}</strong><small>{job.pagesCrawled} pages crawled · {job.createdAt.toLocaleString()}</small></span>{job.errorMessage && <span className="error-text">{job.errorMessage}</span>}</div>)}</div> : <div className="empty"><p>No ingestion jobs yet. Start your first crawl to index this website.</p></div>}</section></>;
}
