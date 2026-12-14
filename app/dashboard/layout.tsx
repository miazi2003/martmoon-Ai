import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { LogoutButton } from "./logout-button";

export const instant = false;

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <div className="dashboard-shell">
      <aside className="sidebar">
        <Link href="/dashboard" className="brand">
          <BrandLogo />
          MARTMOON<span>AI</span>
        </Link>
        <nav>
          <Link href="/dashboard">Overview</Link>
          <Link href="/dashboard/websites">Websites</Link>
          <Link href="/dashboard/api-keys">API keys</Link>
          <Link href="/dashboard/usage">Usage</Link>
          <Link href="/dashboard/subscription">Plan</Link>
          <Link href="/dashboard/conversations">Conversations</Link>
        </nav>
        <div className="sidebar-user">
          <span>{user.name || user.email}</span>
          <LogoutButton />
        </div>
      </aside>
      <main className="dashboard-main">{children}</main>
    </div>
  );
}
