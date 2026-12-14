"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { announceWebsiteMutation } from "@/lib/dashboard/website-sync";

export function WebsiteManager() {
  const router = useRouter();
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;

    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const data = Object.fromEntries(new FormData(form));
      const response = await fetch("/api/dashboard/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        website?: { id: string; name: string; url: string; status: string };
      };
      if (!response.ok || !body.website) {
        setError(body.error || "Unable to add website");
        return;
      }
      form.reset();
      pending.current = false;
    setBusy(false);
      try {
        announceWebsiteMutation({
          type: "created",
          website: {
            id: body.website.id,
            name: body.website.name,
            url: body.website.url,
            status: body.website.status,
            documents: 0,
            conversations: 0,
          },
        });
      } catch (error) {
        console.warn("Website mutation announcement failed", error);
      }
      try {
        router.refresh();
      } catch (error) {
        console.warn("Dashboard refresh after website creation failed", error);
      }
      return;
    } catch {
      setError("Unable to add website");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="add-website">
      <label className="field-group">
        <span className="field-label">Name</span>
        <input required name="name" placeholder="Website name" className="field" />
      </label>
      <label className="field-group">
        <span className="field-label">Website URL</span>
        <input required name="url" type="url" placeholder="https://yourwebsite.com" className="field" />
      </label>
      <button className="button" disabled={busy} aria-busy={busy}>
        {busy ? "Adding…" : "Add website"}
      </button>
      {error && <p role="alert" className="error full">{error}</p>}
    </form>
  );
}
