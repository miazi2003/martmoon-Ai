import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getAvailablePlans } from "@/lib/subscriptions/plans";
import { usageSummary } from "@/lib/usage/service";
export const instant = false;
export default async function SubscriptionPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const [subscription, usage] = await Promise.all([
    prisma.subscription.findUnique({ where: { userId: user.id } }),
    usageSummary(user.id),
  ]);
  const plan = subscription?.plan || "FREE";
  const definition =
    getAvailablePlans().find((item) => item.code === plan) ||
    getAvailablePlans()[0];
  const daily = usage.find((row) => row.period === "DAILY");
  const monthly = usage.find((row) => row.period === "MONTHLY");
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">PLAN & ACCESS</p>
          <h1>Subscription</h1>
          <p className="muted">
            Manage limits and see what is available for your workspace.
          </p>
        </div>
      </header>
      <section className="panel subscription-card">
        <p className="eyebrow">CURRENT PLAN</p>
        <h2>{definition.name}</h2>
        <p className="muted">{definition.description}</p>
        <div className="subscription-meta">
          <span>
            Status: <strong>{subscription?.status || "ACTIVE"}</strong>
          </span>
          {subscription?.expiresAt && (
            <span>
              Expires: {subscription.expiresAt.toISOString().slice(0, 10)}
            </span>
          )}
        </div>
      </section>
      <div className="stats-grid">
        <div className="stat">
          <span>Daily requests</span>
          <strong>
            {daily?.requestCount || 0} / {definition.dailyRequests}
          </strong>
        </div>
        <div className="stat">
          <span>Monthly requests</span>
          <strong>
            {monthly?.requestCount || 0} / {definition.monthlyRequests}
          </strong>
        </div>
        <div className="stat">
          <span>Token limits</span>
          <strong className="small-value">
            {definition.monthlyTokens == null
              ? "Not configured"
              : definition.monthlyTokens.toLocaleString()}
          </strong>
        </div>
      </div>
      <section className="cards-grid">
        {getAvailablePlans().map((item) => (
          <article
            className={`site-card ${item.code === plan ? "selected-plan" : ""}`}
            key={item.code}
          >
            <p className="eyebrow">{item.code}</p>
            <h2>{item.name}</h2>
            <p>{item.description}</p>
            <p className="muted">
              {item.dailyRequests.toLocaleString()} daily requests
              <br />
              {item.monthlyRequests.toLocaleString()} monthly requests
            </p>
            {item.code === plan ? (
              <span className="status active">CURRENT PLAN</span>
            ) : (
              <button className="button secondary" disabled>
                Payments coming soon
              </button>
            )}
          </article>
        ))}
      </section>
    </>
  );
}
