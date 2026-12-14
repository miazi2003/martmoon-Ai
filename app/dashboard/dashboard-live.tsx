"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePolling } from "@/lib/dashboard/use-polling";
import { WEBSITE_MUTATION_EVENT, type WebsiteMutation } from "@/lib/dashboard/website-sync";

type Website = { id: string; name: string; status: string; documents: number; conversations: number };
type Stats = { websites: number; documents: number; conversations: number; messages: number };

export function DashboardLive({ initialWebsites, initialStats }: { initialWebsites: Website[]; initialStats: Stats }) {
  const [visibleData, setVisibleData] = useState({ stats: initialStats, websites: initialWebsites });
  const [mutationVersion, setMutationVersion] = useState(0);
  useEffect(() => {
    const onMutation = (event: Event) => {
      const mutation = (event as CustomEvent<WebsiteMutation>).detail;
      setVisibleData((current) => mutation.type === "created"
        ? { stats: { ...current.stats, websites: current.stats.websites + 1 }, websites: [{ ...mutation.website }, ...current.websites.filter((site) => site.id !== mutation.website.id)] }
        : mutation.type === "deleted"
          ? { stats: { ...current.stats, websites: Math.max(0, current.stats.websites - 1) }, websites: current.websites.filter((site) => site.id !== mutation.websiteId) }
          : current);
      setMutationVersion((version) => version + 1);
    };
    window.addEventListener(WEBSITE_MUTATION_EVENT, onMutation);
    return () => window.removeEventListener(WEBSITE_MUTATION_EVENT, onMutation);
  }, []);
  const load = useCallback(async (signal: AbortSignal) => {
    const [statsResponse, websitesResponse] = await Promise.all([
      fetch("/api/dashboard/stats", { signal, cache: "no-store" }),
      fetch("/api/dashboard/websites", { signal, cache: "no-store" }),
    ]);
    if (!statsResponse.ok || !websitesResponse.ok) throw new Error("Dashboard refresh failed");
    const stats = (await statsResponse.json()) as Stats;
    const data = (await websitesResponse.json()) as { websites: Array<{ id: string; name: string; status: string; _count: { documents: number; conversations: number } }> };
    return { stats, websites: data.websites.map((site) => ({ ...site, documents: site._count.documents, conversations: site._count.conversations })) };
  }, []);
  return <DashboardPoller key={mutationVersion} load={load} initial={visibleData} />;
}

function DashboardPoller({ load, initial }: { load: (signal: AbortSignal) => Promise<{ stats: Stats; websites: Website[] }>; initial: { stats: Stats; websites: Website[] } }) {
  const data = usePolling(load, initial, { intervalMs: 20000 });
  return <>
    <div className="stats-grid"><Stat label="Websites" value={data.stats.websites} /><Stat label="Indexed chunks" value={data.stats.documents} /><Stat label="Conversations" value={data.stats.conversations} /></div>
    <section className="panel"><div className="panel-head"><h2>Your websites</h2><Link href="/dashboard/websites" className="link">Manage all</Link></div>
      {data.websites.length ? <div className="table-list">{data.websites.map((site) => <Link href={`/dashboard/websites/${site.id}`} className="row" key={site.id}><span><strong>{site.name}</strong><small>{site.documents} chunks · {site.conversations} conversations</small></span><span className={`status ${site.status.toLowerCase()}`}>{site.status}</span></Link>)}</div> : <div className="empty"><h3>No websites yet</h3><p>Add your first website to start building its knowledge base.</p><Link href="/dashboard/websites" className="button secondary">Get started</Link></div>}
    </section>
  </>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="stat"><span>{label}</span><strong>{value}</strong></div>;
}
