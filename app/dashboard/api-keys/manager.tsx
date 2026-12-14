"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
type Key = {
  id: string;
  name: string;
  keyPrefix: string;
  websiteId: string | null;
  createdAt: string;
  revokedAt: string | null;
};
export function ApiKeyManager({
  websites,
  initialKeys,
}: {
  websites: { id: string; name: string }[];
  initialKeys: Key[];
}) {
  const router = useRouter();
  const pending = useRef(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
    const response = await fetch("/api/dashboard/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        Object.fromEntries(new FormData(form)),
      ),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "Unable to create key");
    else {
      setSecret(data.secret);
      form.reset();
      router.refresh();
    }
    } catch { setError("Unable to create key"); } finally {
    pending.current = false;
    setBusy(false);
    }
  }
  async function revoke(id: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/dashboard/api-keys/${id}`, { method: "POST" });
      if (!response.ok) throw new Error();
      router.refresh();
    } catch { setError("Unable to revoke key"); }
    finally { pending.current = false; setBusy(false); }
  }
  return (
    <>
      <form className="add-website" onSubmit={create}>
        <input name="name" required placeholder="Key name" className="field" />
        <select name="websiteId" className="field">
          <option value="">All websites</option>
          {websites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </select>
        <button className="button" disabled={busy} aria-busy={busy}>
          {busy ? "Creating…" : "Create key"}
        </button>
        {error && <p role="alert" className="error full">{error}</p>}
      </form>
      {secret && (
        <section className="panel secret-panel">
          <strong>Copy this secret now</strong>
          <p className="muted">It will not be shown again.</p>
          <code>{secret}</code>
          <button className="button small" onClick={() => setSecret("")}>
            Done
          </button>
        </section>
      )}
      <section className="panel">
        <div className="table-list">
          {initialKeys.length ? (
            initialKeys.map((key) => (
              <div className="row" key={key.id}>
                <span>
                  <strong>
                    {key.name} · {key.keyPrefix}…
                  </strong>
                  <small>
                    {key.websiteId ? "Website scoped" : "Account scoped"} ·
                    created {new Date(key.createdAt).toLocaleDateString()}
                  </small>
                </span>
                {key.revokedAt ? (
                  <span className="status error">REVOKED</span>
                ) : (
                  <button
                    className="button danger small"
                    disabled={busy}
                    onClick={() => revoke(key.id)}
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))
          ) : (
            <div className="empty">
              <h3>No API keys</h3>
              <p>Create a key when ready to connect an integration.</p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
