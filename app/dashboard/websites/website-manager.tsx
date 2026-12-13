"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function WebsiteManager() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch("/api/dashboard/websites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error || "Unable to add website");
    else {
      event.currentTarget.reset();
      router.refresh();
    }
    setBusy(false);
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
      <button className="button" disabled={busy}>
        {busy ? "Adding…" : "Add website"}
      </button>
      {error && <p className="error full">{error}</p>}
    </form>
  );
}
