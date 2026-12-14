import Link from "next/link";
import { AuthForm } from "../(auth)/auth-form";

export default function RegisterPage() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow brand-label"><BrandLogo />MARTMOON AI</p>
        <h1>Start building</h1>
        <p className="muted">Create a workspace for your website chatbot.</p>
        <AuthForm mode="register" />
        <p className="muted text-center">
          Already have an account?{" "}
          <Link href="/login" className="link">
            Log in
          </Link>
        </p>
      </div>
    </main>
  );
}
import { BrandLogo } from "../brand-logo";
