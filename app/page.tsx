import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "./brand-logo";
import { DemoChat } from "./demo/demo-chat";
import { LandingIcon, type LandingIconName } from "./landing/icons";
import { IntelligenceScene } from "./landing/intelligence-scene";
import styles from "./landing/landing.module.css";

export const metadata: Metadata = {
  title: "MARTMOON AI | Turn your website into an intelligent assistant",
  description: "Connect your website, index its content, and give visitors grounded answers with a MARTMOON AI assistant.",
};

const benefits: { icon: LandingIconName; title: string; description: string }[] = [
  { icon: "book", title: "Answers grounded in your content", description: "Give visitors responses drawn from the pages you choose to index." },
  { icon: "shield", title: "Private workspaces", description: "Website content and conversations stay scoped to their workspace." },
  { icon: "code", title: "A simple website integration", description: "Add your assistant with the website-specific embed code." },
];

const workflow = [
  { number: "01", title: "Connect your website", description: "Add a public website to your workspace and start an ingestion job." },
  { number: "02", title: "Build its knowledge", description: "MARTMOON AI crawls allowed pages, indexes their content, and prepares it for retrieval." },
  { number: "03", title: "Add the assistant", description: "Copy the website’s embed code and place it on your site." },
];

const features: { icon: LandingIconName; title: string; description: string }[] = [
  { icon: "globe", title: "Website crawling", description: "Discover same-origin pages and respect each site’s robots policy." },
  { icon: "layers", title: "Searchable knowledge", description: "Turn extracted page content into chunks for relevant retrieval." },
  { icon: "spark", title: "Context-aware responses", description: "Use retrieved website content to ground assistant answers." },
  { icon: "quote", title: "Source citations", description: "Show the pages used to answer when relevant sources are available." },
  { icon: "code", title: "Embeddable chat", description: "Connect a website assistant with its dedicated widget code." },
  { icon: "chart", title: "Usage insights", description: "Review request and token usage across an account." },
];

const useCases = ["Product and service websites", "Customer support pages", "Business websites", "Knowledge bases and help centers"];

const questions = [
  { question: "How does MARTMOON AI answer questions?", answer: "It retrieves relevant content from your indexed website pages and uses that context to generate an answer. Source links are shown when the retrieval pipeline returns them." },
  { question: "How do I add the assistant to my site?", answer: "Create a workspace, add a website, and use the website-specific embed code shown in its dashboard." },
  { question: "Can it read JavaScript-rendered pages?", answer: "The crawler can render pages that need JavaScript. It continues to follow robots.txt, same-origin, and network safety rules, so protected or blocked pages are not accessed." },
  { question: "How is workspace data separated?", answer: "Website content and conversations are queried within their workspace and tenant scope." },
];

function Wordmark() {
  return <Link href="/" className={styles.brand} aria-label="MARTMOON AI home">
    <BrandLogo />
    <span className={styles.wordmark}>MARTMOON <span>AI</span></span>
  </Link>;
}

function NavigationLinks({ mobile = false }: { mobile?: boolean }) {
  return <>
    <a href="#features" className={mobile ? styles.mobileNavLink : styles.navLink}>Features</a>
    <a href="#how-it-works" className={mobile ? styles.mobileNavLink : styles.navLink}>How it works</a>
    <a href="#live-demo" className={mobile ? styles.mobileNavLink : styles.navLink}>Live demo</a>
  </>;
}

export default function Home() {
  return <main className={styles.site}>
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Wordmark />
        <nav className={styles.desktopNav} aria-label="Main navigation"><NavigationLinks /></nav>
        <div className={styles.desktopActions}>
          <Link href="/login" className={styles.loginLink}>Log in</Link>
          <Link href="/register" className={styles.navCta}>Start free</Link>
        </div>
        <details className={styles.mobileMenu}>
          <summary aria-label="Open navigation menu"><span /> <span /></summary>
          <nav className={styles.mobileMenuPanel} aria-label="Mobile navigation">
            <NavigationLinks mobile />
            <Link href="/login" className={styles.mobileNavLink}>Log in</Link>
            <Link href="/register" className={styles.mobileCta}>Start free</Link>
          </nav>
        </details>
      </div>
    </header>

    <section className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.heroGlow} aria-hidden="true" />
      <div className={styles.container}>
        <div className={styles.heroGrid}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span className={styles.eyebrowDot} /> Website knowledge, ready to answer</p>
            <h1 id="hero-title">Your website.<br />Powered by <span>Artificial Intelligence.</span></h1>
            <div className={styles.accentLine} aria-hidden="true" />
            <p className={styles.heroDescription}>Connect your website, index its content, and give visitors instant, context-aware answers.</p>
            <div className={styles.heroActions}>
              <Link href="/register" className={styles.primaryButton}>Start building →</Link>
              <Link href="/demo" className={styles.secondaryButton}>Experience live demo →</Link>
            </div>
            <p className={styles.heroNote}>For public website content. Your workspace stays yours.</p>
          </div>
          <IntelligenceScene />
        </div>
        <div className={styles.heroUnderlay} aria-hidden="true">
          <svg viewBox="0 0 640 320" fill="none">
            <path d="M20 244 120 172l76 34 78-120 95 88 82-60 118 67 48-80" />
            <path d="m120 172 26 104 127-190 20 148 76-60 41 93 141-86 66 14" />
            <path d="m196 206 97-120 95 88 123 67 106-101" />
            {[ [20,244], [120,172], [196,206], [274,86], [369,174], [451,114], [569,181], [617,101], [146,276], [363,234], [511,148] ].map(([cx, cy], index) => <circle key={index} cx={cx} cy={cy} r={index % 3 === 0 ? 4 : 2.5} />)}
          </svg>
        </div>
      </div>
    </section>

    <section className={styles.benefits} aria-label="MARTMOON AI benefits">
      <div className={`${styles.container} ${styles.benefitGrid}`}>
        {benefits.map((item) => <article className={styles.benefit} key={item.title}>
          <span className={styles.iconBox}><LandingIcon name={item.icon} /></span>
          <div><h2>{item.title}</h2><p>{item.description}</p></div>
        </article>)}
      </div>
    </section>

    <section className={styles.showcase} aria-labelledby="showcase-title">
      <div className={`${styles.container} ${styles.showcaseGrid}`}>
        <div className={styles.sectionIntro}>
          <p className={styles.sectionLabel}>A workspace for your website</p>
          <h2 id="showcase-title">From pages to a helpful assistant.</h2>
          <p>Keep the source content, assistant, and conversations organized in one website workspace.</p>
          <a className={styles.inlineLink} href="#how-it-works">See how it works <span aria-hidden="true">→</span></a>
        </div>
        <div className={styles.workspace} aria-label="Illustrative workspace interface preview">
          <div className={styles.workspaceBar}><span className={styles.windowDots}><i /><i /><i /></span><span>Illustrative workspace preview</span><span className={styles.workspaceMenu}>···</span></div>
          <div className={styles.workspaceBody}>
            <aside className={styles.workspaceSidebar}>
              <div className={styles.workspaceBrand}><span className={styles.workspaceMark}>M</span><span>MARTMOON AI</span></div>
              <p className={styles.sidebarCaption}>WORKSPACE</p>
              <span className={styles.sidebarItem}><LandingIcon name="globe" /> Websites</span>
              <span className={styles.sidebarItem}><LandingIcon name="quote" /> Conversations</span>
              <span className={styles.sidebarItem}><LandingIcon name="chart" /> Usage</span>
            </aside>
            <div className={styles.workspaceContent}>
              <div className={styles.workspaceHeading}><div><span className={styles.sectionLabel}>WEBSITE</span><h3>Example Domain</h3><p>example.com</p></div><span className={styles.connected}><i /> Website</span></div>
              <div className={styles.workspaceKnowledge}>
                <div className={styles.knowledgeHead}><span>Website knowledge</span><span>Content overview</span></div>
                <div className={styles.knowledgeRow}><span className={styles.documentIcon}><LandingIcon name="file" /></span><span><strong>Indexed page content</strong><small>Searchable chunks from your website</small></span><LandingIcon name="check" /></div>
                <div className={styles.knowledgeRow}><span className={styles.documentIcon}><LandingIcon name="spark" /></span><span><strong>Assistant responses</strong><small>Answers grounded in retrieved sources</small></span><LandingIcon name="check" /></div>
              </div>
              <div className={styles.widgetHint}><LandingIcon name="code" /><span><strong>Ready to connect</strong><small>Copy your website’s widget embed code</small></span></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section className={styles.workflowSection} id="how-it-works" aria-labelledby="workflow-title">
      <div className={styles.container}>
        <div className={styles.centerIntro}><p className={styles.sectionLabel}>How it works</p><h2 id="workflow-title">A clear path from website to assistant.</h2><p>Start with a site you own. Finish with a helpful way for visitors to find answers.</p></div>
        <IntelligenceScene story /><div className={styles.workflowGrid}>
          {workflow.map((step) => <article className={styles.workflowStep} key={step.number}>
            <span className={styles.stepNumber}>{step.number}</span><h3>{step.title}</h3><p>{step.description}</p>
          </article>)}
        </div>
      </div>
    </section>

    <section className={styles.featureSection} id="features" aria-labelledby="features-title">
      <div className={styles.container}>
        <div className={styles.featureHeader}><div><p className={styles.sectionLabel}>Made for useful answers</p><h2 id="features-title">The pieces of a grounded assistant.</h2></div><p>Everything connects back to your site’s content and the experience you want visitors to have.</p></div>
        <div className={styles.featureGrid}>
          {features.map((item) => <article className={styles.feature} key={item.title}><span className={styles.featureIcon}><LandingIcon name={item.icon} /></span><h3>{item.title}</h3><p>{item.description}</p></article>)}
        </div>
      </div>
    </section>

    <section className={styles.liveDemo} id="live-demo" aria-labelledby="live-demo-title">
      <div className={`${styles.container} ${styles.liveDemoGrid}`}>
        <div className={styles.demoIntro}><p className={styles.sectionLabel}>Try the assistant</p><h2 id="live-demo-title">Ask something about the website.</h2><p>This live example uses the existing Example Domain knowledge base. Ask a question to see a real response and its source.</p><span className={styles.demoProvider}><span className={styles.providerDot} /> Gemini-powered demo</span></div>
        <DemoChat variant="landing" />
      </div>
    </section>

    <section className={styles.useCases} aria-labelledby="use-cases-title">
      <div className={styles.container}>
        <div className={styles.featureHeader}><div><p className={styles.sectionLabel}>Where it fits</p><h2 id="use-cases-title">Useful wherever visitors need context.</h2></div><p>Use your website’s information to help people get to the right answer sooner.</p></div>
        <ul className={styles.useCaseList}>{useCases.map((useCase) => <li key={useCase}><span><LandingIcon name="check" /></span>{useCase}</li>)}</ul>
      </div>
    </section>

    <section className={styles.faq} aria-labelledby="faq-title">
      <div className={`${styles.container} ${styles.faqGrid}`}>
        <div className={styles.sectionIntro}><p className={styles.sectionLabel}>Good to know</p><h2 id="faq-title">A few common questions.</h2><p>More detail about how a website assistant is built and used.</p></div>
        <div className={styles.faqList}>{questions.map((item) => <details key={item.question} className={styles.faqItem}><summary>{item.question}<span aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</div>
      </div>
    </section>

    <section className={styles.finalCta}>
      <div className={`${styles.container} ${styles.finalCtaInner}`}><div><p className={styles.sectionLabel}>Start with your website</p><h2>Make your content easier to explore.</h2><p>Create a workspace and build an assistant around the information you already share.</p></div><Link href="/register" className={styles.primaryButton}>Create your workspace</Link></div>
    </section>

    <footer className={styles.footer}>
      <div className={`${styles.container} ${styles.footerInner}`}><div><Wordmark /><p>Website knowledge, made useful.</p></div><nav aria-label="Footer navigation"><a href="#features">Features</a><a href="#how-it-works">How it works</a><Link href="/demo">Live demo</Link><Link href="/login">Log in</Link><Link href="/register">Start free</Link></nav><small>© MARTMOON AI</small></div>
    </footer>
  </main>;
}
