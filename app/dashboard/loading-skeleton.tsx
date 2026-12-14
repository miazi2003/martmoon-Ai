export function DashboardSkeleton({ kind = "overview" }: { kind?: "overview" | "websites" | "detail" | "conversations" | "usage" | "keys" | "plan" }) {
  return <div role="status" aria-label="Loading page" aria-busy="true">
    <div className="page-header" aria-hidden="true"><div><div className="skeleton skeleton-label" /><div className="skeleton skeleton-title" /><div className="skeleton skeleton-copy" /></div></div>
    <div aria-hidden="true">
      {["overview", "detail", "usage", "plan"].includes(kind) && <div className="stats-grid">{[0, 1, 2].map(i => <div className="stat" key={i}><div className="skeleton skeleton-label" /><div className="skeleton skeleton-number" /></div>)}</div>}
      {["websites", "keys"].includes(kind) && <div className="add-website">{[0, 1, 2].map(i => <div className="skeleton skeleton-input" key={i} />)}</div>}
      {kind === "websites" ? <div className="cards-grid">{[0, 1, 2].map(i => <div className="site-card" key={i}><div className="skeleton skeleton-label" /><div className="skeleton skeleton-title" /><div className="skeleton skeleton-copy" /><div className="site-meta"><div className="skeleton skeleton-label" /></div></div>)}</div> : <section className="panel"><div className="skeleton skeleton-label" />{[0, 1, 2].map(i => <div className={kind === "conversations" ? "conversation" : "row"} key={i}><div className="skeleton skeleton-copy" /><div className="skeleton skeleton-label" /></div>)}</section>}
    </div>
  </div>;
}
