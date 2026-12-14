"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { announceWebsiteMutation } from "@/lib/dashboard/website-sync";

export function WebsiteActions({ websiteId }: { websiteId: string }) {
  const router = useRouter();
  const pending = useRef(false);
  const [operation, setOperation] = useState<"ingest" | "delete" | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function ingest() {
    if (pending.current) return;
    pending.current = true;
    setOperation("ingest");
    try {
    setBusy(true);
    setMessage("");
    const response = await fetch(
      `/api/dashboard/websites/${websiteId}/ingest`,
      { method: "POST" },
    );
    const body = (await response.json().catch(() => ({}))) as { error?: string; jobId?: string; status?: string };
    setMessage(response.ok ? "Crawl started" : body.error || "Unable to start crawl");
    if (response.ok && body.jobId && body.status) {
      announceWebsiteMutation({ type: "ingestion-started", websiteId, jobId: body.jobId, status: body.status });
    }
    setBusy(false);
    } catch { setMessage("Unable to start crawl"); }
    finally { pending.current = false; setBusy(false); setOperation(null); }
  }
  async function remove() {
    if (pending.current || !confirm("Delete this website and its indexed content?")) return;
    pending.current = true;
    setOperation("delete");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/dashboard/websites/${websiteId}`, { method: "DELETE" });
      if (response.ok) {
        announceWebsiteMutation({ type: "deleted", websiteId });
        router.push("/dashboard/websites");
      } else setMessage("Unable to delete website");
    } catch {
      setMessage("Unable to delete website");
    } finally {
      pending.current = false;
      setOperation(null);
      setBusy(false);
    }
  }
  return (
    <div className="actions">
      <button className="button" onClick={ingest} disabled={busy} aria-busy={operation === "ingest"}>
        {operation === "ingest" ? "Starting…" : "Start ingestion"}
      </button>
      <button className="button danger" onClick={remove} disabled={busy} aria-busy={operation === "delete"}>
        {operation === "delete" ? "Deleting…" : "Delete"}
      </button>
      {message && <span role="status" className="muted">{message}</span>}
    </div>
  );
}
