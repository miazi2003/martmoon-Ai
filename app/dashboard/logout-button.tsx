"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function LogoutButton() {
  const router = useRouter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
    <button
      className="logout"
      disabled={busy}
      aria-busy={busy}
      onClick={async () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
        const response = await fetch("/api/auth/logout", { method: "POST" });
        if (!response.ok) throw new Error();
        router.push("/");
        router.refresh();
        } catch { setError("Unable to log out. Please try again."); }
        finally { pending.current = false; setBusy(false); }
      }}
    >
      {busy ? "Logging out…" : "Log out"}
    </button>
    {error && <p role="alert">{error}</p>}
    </>
  );
}
