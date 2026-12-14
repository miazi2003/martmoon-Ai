"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePolling } from "@/lib/dashboard/use-polling";
import { WEBSITE_MUTATION_EVENT, type WebsiteListItem, type WebsiteMutation } from "@/lib/dashboard/website-sync";

type Site = WebsiteListItem;

export function WebsitesLive({ initial }: { initial: Site[] }) {
  const [visibleSites, setVisibleSites] = useState(initial);
  const [mutationVersion, setMutationVersion] = useState(0);

  useEffect(() => {
    const onMutation = (event: Event) => {
      const mutation = (event as CustomEvent<WebsiteMutation>).detail;
      setVisibleSites((current) => mutation.type === "created"
        ? [mutation.website, ...current.filter((site) => site.id !== mutation.website.id)]
        : mutation.type === "deleted"
          ? current.filter((site) => site.id !== mutation.websiteId)
          : current);
      setMutationVersion((version) => version + 1);
    };
    window.addEventListener(WEBSITE_MUTATION_EVENT, onMutation);
    return () => window.removeEventListener(WEBSITE_MUTATION_EVENT, onMutation);
  }, []);

  return <WebsitePoller key={mutationVersion} initial={visibleSites} />;
}

function WebsitePoller({ initial }: { initial: Site[] }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch("/api/dashboard/websites", { signal, cache: "no-store" });
    if (!response.ok) throw new Error();
    const data = await response.json() as { websites: Array<{ id: string; name: string; url: string; status: string; _count: { documents: number; conversations: number } }> };
    return data.websites.map((site) => ({ ...site, documents: site._count.documents, conversations: site._count.conversations }));
  }, []);
  const sites = usePolling(load, initial, { intervalMs: 20000 });
  return sites.length ? <div className="cards-grid">{sites.map((site) => <Link href={`/dashboard/websites/${site.id}`} className="site-card" key={site.id}><div className="site-card-top"><span className="site-icon">↗</span><span className={`status ${site.status.toLowerCase()}`}>{site.status}</span></div><h2>{site.name}</h2><p>{site.url}</p><div className="site-meta"><span>{site.documents} chunks</span><span>{site.conversations} chats</span></div></Link>)}</div> : <div className="panel"><div className="empty"><h3>Your knowledge base is empty</h3><p>Add a website above to begin indexing content.</p></div></div>;
}
