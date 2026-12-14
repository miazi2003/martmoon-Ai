import Link from "next/link";
import { AuthForm } from "../(auth)/auth-form";

export default function LoginPage() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow brand-label"><BrandLogo />MARTMOON AI</p>
        <h1>Welcome back</h1>
        <p className="muted">Sign in to manage your website assistant.</p>
        <AuthForm mode="login" />
        <p className="muted text-center">
          New here?{" "}
          <Link href="/register" className="link">
            Create an account
          </Link>
        </p>
      </div>
    </main>
  );
}
import { BrandLogo } from "../brand-logo";
