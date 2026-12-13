import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { usageSummary } from "@/lib/usage/service";
export const instant = false;
export default async function UsagePage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const usage = await usageSummary(user.id);
  const daily = usage.filter((row) => row.period === "DAILY").slice(0, 7);
  const monthly = usage.filter((row) => row.period === "MONTHLY").slice(0, 6);
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">OPERATIONS</p>
          <h1>Usage</h1>
          <p className="muted">Request and token usage across your account.</p>
        </div>
      </header>
      <div className="stats-grid">
        <div className="stat">
          <span>Daily limit</span>
          <strong>{process.env.USAGE_DAILY_REQUEST_LIMIT || 100}</strong>
        </div>
        <div className="stat">
          <span>Monthly limit</span>
          <strong>{process.env.USAGE_MONTHLY_REQUEST_LIMIT || 3000}</strong>
        </div>
        <div className="stat">
          <span>Latest requests</span>
          <strong>{daily[0]?.requestCount || 0}</strong>
        </div>
      </div>
      <div className="cards-grid">
        <UsageCard title="Daily" rows={daily} />
        <UsageCard title="Monthly" rows={monthly} />
      </div>
    </>
  );
}
function UsageCard({
  title,
  rows,
}: {
  title: string;
  rows: {
    periodStart: Date;
    requestCount: number;
    totalTokens: number | null;
  }[];
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
      </div>
      {rows.length ? (
        <div className="table-list">
          {rows.map((row) => (
            <div className="row" key={row.periodStart.toISOString()}>
              <span>{row.periodStart.toISOString().slice(0, 10)}</span>
              <span>
                {row.requestCount} requests ·{" "}
                {row.totalTokens == null
                  ? "tokens unavailable"
                  : `${row.totalTokens} tokens`}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">
          <p>No usage recorded yet.</p>
        </div>
      )}
    </section>
  );
}
