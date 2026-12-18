"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import styles from "./scene.module.css";

const stages = ["Connect your website", "Extract website knowledge", "Build your AI assistant", "Deploy the chatbot", "Answer visitor questions"];

export function IntelligenceScene({ story = false }: { story?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const context = gsap.context(() => {
        gsap.from("[data-window]", { y: 30, opacity: 0, stagger: .15, duration: 1, ease: "power3.out" });
        if (story) {
          const timeline = gsap.timeline({ scrollTrigger: { trigger: root.current, start: "top 15%", end: "+=1600", pin: window.innerWidth > 800, scrub: .6 } });
          stages.forEach((_, index) => timeline.to(`[data-step="${index}"]`, { opacity: 1, color: "#16a34a", duration: 1 }).to("[data-node]", { scale: 1 + index * .025, duration: .4 }, "<"));
        }
      }, root);
      return () => context.revert();
    });
    return () => media.revert();
  }, [story]);
  return <div ref={root} className={`${styles.scene} ${story ? styles.story : ""}`}>
    <p className={styles.caption}>Illustrative product journey</p>
    <div className={styles.network}>
      <svg className={styles.connections} viewBox="0 0 600 440" aria-hidden="true"><path d="M100 100C300 100 150 230 300 220S400 350 520 320" /><path d="M100 140C240 140 190 260 300 220S440 280 520 360" /></svg>
      <div data-window className={styles.browser}><div className={styles.bar}>◦ ◦ ◦ <span>example.com</span></div><strong>Website content</strong><i /><i /><i /><div className={styles.scan} /><small>Discover · extract · index</small></div>
      <div data-node className={styles.node}><span>AI</span><small>Knowledge engine</small></div>
      <div data-window className={styles.chat}><div className={styles.bar}>Website assistant <span>Example</span></div><p>What is this website for?</p><p>Example Domain is for illustrative examples in documents.</p><small>Source: example.com</small><div className={styles.typing}><i /><i /><i /></div></div>
    </div>
    {story && <ol className={styles.steps}>{stages.map((stage, index) => <li key={stage} data-step={index}><span>0{index + 1}</span>{stage}</li>)}</ol>}
  </div>;
}
