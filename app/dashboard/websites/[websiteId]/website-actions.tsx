"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function WebsiteActions({ websiteId }: { websiteId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function ingest() {
    setBusy(true);
    setMessage("");
    const response = await fetch(
      `/api/dashboard/websites/${websiteId}/ingest`,
      { method: "POST" },
    );
    setMessage(
      response.ok
        ? "Crawl started"
        : (await response.json()).error || "Unable to start crawl",
    );
    setBusy(false);
    router.refresh();
  }
  async function remove() {
    if (!confirm("Delete this website and its indexed content?")) return;
    const response = await fetch(`/api/dashboard/websites/${websiteId}`, {
      method: "DELETE",
    });
    if (response.ok) router.push("/dashboard/websites");
    else setMessage("Unable to delete website");
  }
  return (
    <div className="actions">
      <button className="button" onClick={ingest} disabled={busy}>
        {busy ? "Starting…" : "Start ingestion"}
      </button>
      <button className="button danger" onClick={remove}>
        Delete
      </button>
      {message && <span className="muted">{message}</span>}
    </div>
  );
}
