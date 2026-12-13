"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error || "Unable to continue");
    else router.push("/dashboard");
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === "register" && (
        <input name="name" placeholder="Your name" className="field" />
      )}
      <input
        required
        name="email"
        type="email"
        placeholder="you@company.com"
        className="field"
      />
      <input
        required
        name="password"
        type="password"
        minLength={8}
        placeholder="Password (8+ characters)"
        className="field"
      />
      {error && <p className="error">{error}</p>}
      <button disabled={busy} className="button w-full">
        {busy ? "Working…" : mode === "login" ? "Log in" : "Create account"}
      </button>
    </form>
  );
}
