import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { DemoChat } from "./demo-chat";

export const metadata: Metadata = {
  title: "Live chatbot demo | MARTMOON AI",
  description: "Try a Gemini chatbot grounded in Example Domain website content.",
};

export default function DemoPage() {
  return (
    <main className="landing demo-page">
      <nav className="landing-nav">
        <Link href="/" className="brand"><BrandLogo /> MARTMOON<span>AI</span></Link>
        <Link href="/register" className="button small">Create your workspace</Link>
      </nav>
      <section className="demo-hero">
        <p className="eyebrow">LIVE PORTFOLIO DEMO</p>
        <h1>Ask a question grounded in website content.</h1>
        <p className="hero-copy">This assistant answers from the crawled Example Domain page and uses Google Gemini for retrieval and chat.</p>
        <DemoChat />
        <Link href="/" className="text-link">Back to MARTMOON AI</Link>
      </section>
    </main>
  );
}
