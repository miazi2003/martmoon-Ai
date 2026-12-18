"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePolling } from "@/lib/dashboard/use-polling";
import { tracePolling } from "@/lib/dashboard/polling-diagnostics";
import { WEBSITE_MUTATION_EVENT, type WebsiteMutation } from "@/lib/dashboard/website-sync";
import { FreeModeNote } from "../free-mode-note";

export type CrawlHistoryJob = { id: string; status: string; pagesCrawled: number; createdAt: string; completedAt: string | null; errorMessage: string | null };
type Detail = { id: string; name: string; url: string; status: string; lastCrawledAt: string | null; counts: { documents: number; conversations: number }; crawlJobs: CrawlHistoryJob[] };

export function WebsiteLive({ initial, children }: { initial: Detail; children?: React.ReactNode }) {
  useEffect(() => {
    console.info("[dashboard-polling] CLIENT MOUNT — trace-v2", {
      origin: window.location.origin,
      pathname: window.location.pathname,
      mode: process.env.NODE_ENV,
    });
  }, []);
  const [current, setCurrent] = useState(initial);
  const [refreshVersion, setRefreshVersion] = useState(0);
  useEffect(() => {
    const onMutation = (event: Event) => {
      const mutation = (event as CustomEvent<WebsiteMutation>).detail;
      if (mutation.type === "ingestion-started" && mutation.websiteId === initial.id) {
        tracePolling("ingestion-event", { jobId: mutation.jobId, status: mutation.status });
        setCurrent((previous) => ({ ...previous, status: "CRAWLING", crawlJobs: [{ id: mutation.jobId, status: mutation.status, pagesCrawled: 0, createdAt: new Date().toISOString(), completedAt: null, errorMessage: null }, ...previous.crawlJobs.filter((job) => job.id !== mutation.jobId)].slice(0, 5) }));
        setRefreshVersion((version) => version + 1);
      }
    };
    window.addEventListener(WEBSITE_MUTATION_EVENT, onMutation);
    return () => window.removeEventListener(WEBSITE_MUTATION_EVENT, onMutation);
  }, [initial.id]);
  return <WebsitePoller key={refreshVersion} initial={current} onUpdate={setCurrent}>{children}</WebsitePoller>;
}

function WebsitePoller({ initial, onUpdate, children }: { initial: Detail; onUpdate: (value: Detail) => void; children?: React.ReactNode }) {
  const latest = useRef(initial);
  const websiteId = initial.id;
  const load = useCallback(async (signal: AbortSignal) => {
    tracePolling("detail-fetch", { url: `/api/dashboard/websites/${websiteId}` });
    const response = await fetch(`/api/dashboard/websites/${websiteId}`, { signal, cache: "no-store" });
    tracePolling("detail-http", { status: response.status, cacheControl: response.headers.get("cache-control") });
    if (!response.ok) throw new Error();
    const next = await response.json() as Detail;
    signal.throwIfAborted();
    const previousJob = latest.current.crawlJobs[0];
    const nextJob = next.crawlJobs[0];
    tracePolling("detail-job", { id: nextJob?.id, status: nextJob?.status, updatedAt: (nextJob as { updatedAt?: string } | undefined)?.updatedAt });
    if (previousJob && (!nextJob || (nextJob.id !== previousJob.id && nextJob.createdAt < previousJob.createdAt))) { tracePolling("discard-stale", { previousId: previousJob.id, nextId: nextJob?.id }); return latest.current; }
    latest.current = next;
    onUpdate(next);
    return next;
  }, [websiteId, onUpdate]);
  const intervalMs = useCallback((value: Detail) => ["QUEUED", "RUNNING"].includes(value.crawlJobs[0]?.status || "") ? 2500 : 15000, []);
  const data = usePolling(load, initial, { intervalMs });
  useEffect(() => { tracePolling("history-rendered", { jobId: data.crawlJobs[0]?.id, status: data.crawlJobs[0]?.status }); }, [data]);
  return <><div className="stats-grid"><div className="stat"><span>Indexed chunks</span><strong>{data.counts.documents}</strong></div><div className="stat"><span>Conversations</span><strong>{data.counts.conversations}</strong></div><div className="stat"><span>Latest status</span><strong className="small-value">{data.status}</strong></div></div>{children}<section className="panel"><div className="panel-head"><h2>Ingestion history</h2></div>{data.lastCrawledAt && <p className="muted">Last crawled: {new Date(data.lastCrawledAt).toLocaleString()}</p>}{data.crawlJobs.length ? <div className="table-list">{data.crawlJobs.map((job) => <CrawlHistoryEntry key={job.id} job={job} />)}</div> : <div className="empty"><p>No ingestion jobs yet. Start your first crawl to index this website.</p></div>}</section></>;
}

export function CrawlHistoryEntry({ job }: { job: CrawlHistoryJob }) {
  const active = job.status === "QUEUED" || job.status === "RUNNING";
  const completed = job.status === "COMPLETED";
  const label = completed ? "✓ Completed · 100%" : job.status === "RUNNING" ? "Crawling…" : job.status === "QUEUED" ? "Queued…" : job.status === "FAILED" ? "Failed" : "Cancelled";
  return <article className="crawl-entry">
    <div className="crawl-status-line">
      <span role="status" className={`status crawl-status ${job.status.toLowerCase()}`}>{label}</span>
      <FreeModeNote />
    </div>
    {(active || completed) && <div className={`crawl-progress ${completed ? "is-complete" : "is-active"}`} role="progressbar" aria-label={active ? "Crawl in progress" : "Crawl completed"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={completed ? 100 : undefined}><span /></div>}
    <p className="crawl-details">{job.pagesCrawled} pages crawled</p>
    <p className="crawl-time">Started {new Date(job.createdAt).toLocaleString()}{job.completedAt && <><br />Finished {new Date(job.completedAt).toLocaleString()}</>}</p>
    {job.errorMessage && <p className="crawl-error">{job.errorMessage}</p>}
  </article>;
}

