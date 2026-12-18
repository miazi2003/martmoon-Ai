import Link from "next/link";
import { BrandLogo } from "./brand-logo";

export default function Home() {
  return (
    <main className="landing">
      <nav className="landing-nav">
        <span className="brand">
          <BrandLogo />
          MARTMOON<span>AI</span>
        </span>
        <div>
          <Link href="/login" className="nav-link">
            Log in
          </Link>
          <Link href="/register" className="button small">
            Start free
          </Link>
        </div>
      </nav>
      <section className="hero">
        <p className="eyebrow">YOUR WEBSITE, ANSWERED</p>
        <h1>Turn your website into a helpful AI assistant.</h1>
        <p className="hero-copy">
          Connect your site, index its knowledge, and give visitors clear
          answers grounded in the content you already own.
        </p>
        <div className="hero-actions">
          <Link href="/register" className="button">
            Create your workspace
          </Link>
          <Link href="/demo" className="text-link">
            Try the live demo →
          </Link>
          <Link href="/login" className="text-link">
            Sign in →
          </Link>
        </div>
      </section>
      <div className="hero-note">
        <span>01</span>
        <p>Grounded in your content</p>
        <span>02</span>
        <p>Private by tenant</p>
        <span>03</span>
        <p>Ready for visitors</p>
      </div>
    </main>
  );
}
