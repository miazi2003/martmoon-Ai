"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
    const response = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error || "Unable to continue");
    else router.push("/dashboard");
    } catch { setError("Unable to continue. Please try again."); } finally {
    pending.current = false;
    setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === "register" && (
        <label className="field-group">
          <span className="field-label">Name</span>
          <input name="name" placeholder="Your name" className="field" />
        </label>
      )}
      <label className="field-group">
        <span className="field-label">Email address</span>
        <input required name="email" type="email" placeholder="you@company.com" className="field" />
      </label>
      <label className="field-group">
        <span className="field-label">Password</span>
        <input required name="password" type="password" minLength={8} placeholder="8+ characters" className="field" />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button disabled={busy} aria-busy={busy} className="button w-full">
        {busy ? "Working…" : mode === "login" ? "Log in" : "Create account"}
      </button>
    </form>
  );
}
