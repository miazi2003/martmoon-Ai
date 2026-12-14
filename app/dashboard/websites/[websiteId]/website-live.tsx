"use client";
import { useCallback } from "react";
import { usePolling } from "@/lib/dashboard/use-polling";
type Detail = { id: string; name: string; url: string; status: string; lastCrawledAt: string | null; counts: { documents: number; conversations: number }; crawlJobs: Array<{ id: string; status: string; pagesCrawled: number; createdAt: string; completedAt: string | null; errorMessage: string | null }> };
export function WebsiteLive({ initial }: { initial: Detail }) {
  const load = useCallback(async (signal: AbortSignal) => { const response = await fetch(`/api/dashboard/websites/${initial.id}`, { signal, cache: "no-store" }); if (!response.ok) throw new Error(); return await response.json() as Detail; }, [initial.id]);
  const stopWhen = useCallback((value: Detail) => !["QUEUED", "RUNNING"].includes(value.crawlJobs[0]?.status || ""), []);
  const data = usePolling(load, initial, { intervalMs: 3000, stopWhen });
  return <><div className="stats-grid"><div className="stat"><span>Indexed chunks</span><strong>{data.counts.documents}</strong></div><div className="stat"><span>Conversations</span><strong>{data.counts.conversations}</strong></div><div className="stat"><span>Latest status</span><strong className="small-value">{data.status}</strong></div></div><section className="panel"><div className="panel-head"><h2>Ingestion history</h2></div>{data.crawlJobs.length ? <div className="table-list">{data.crawlJobs.map((job) => <div className="row" key={job.id}><span><strong>{job.status}</strong><small>{job.pagesCrawled} pages crawled · {new Date(job.createdAt).toLocaleString()}</small></span>{job.errorMessage && <span className="error-text">{job.errorMessage}</span>}</div>)}</div> : <div className="empty"><p>No ingestion jobs yet. Start your first crawl to index this website.</p></div>}</section></>;
}
