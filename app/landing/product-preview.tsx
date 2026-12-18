import styles from "./landing.module.css";
import { LandingIcon } from "./icons";

export function ProductPreview() {
  return <aside className={styles.previewWrap} aria-label="Illustrative assistant conversation">
    <div className={styles.previewGlow} aria-hidden="true" />
    <div className={styles.previewCard}>
      <div className={styles.previewHeader}>
        <span className={styles.assistantAvatar}><LandingIcon name="chat" /></span>
        <span className={styles.assistantIdentity}><strong>Website assistant</strong><small>Example Domain knowledge base</small></span>
        <span className={styles.previewReady}><i /> Preview</span>
      </div>
      <div className={styles.previewBody}>
        <span className={styles.previewCaption}>Illustrative conversation</span>
        <div className={styles.assistantMessage}>Hi there. Ask me about the information on this website.</div>
        <div className={styles.visitorMessage}>What is Example Domain used for?</div>
        <div className={styles.assistantReply}>It is reserved for use in illustrative examples in documents, so it can be used without prior coordination.</div>
        <a className={styles.previewSource} href="https://example.com" target="_blank" rel="noreferrer"><LandingIcon name="quote" /> Source: example.com <span aria-hidden="true">↗</span></a>
      </div>
      <div className={styles.previewSuggestions} aria-label="Illustrative suggested questions"><span>What is this domain?</span><span>Can I use it in examples?</span></div>
      <div className={styles.previewComposer} aria-hidden="true"><span>Ask about this website…</span><span className={styles.previewSend}><svg viewBox="0 0 20 20"><path d="M3 10h13m-5-5 5 5-5 5" /></svg></span></div>
      <div className={styles.previewFooter}><span><LandingIcon name="layers" /> Website content</span><span><LandingIcon name="check" /> Source linked</span></div>
    </div>
    <div className={styles.previewNote}><span className={styles.previewNoteIcon}><LandingIcon name="globe" /></span><span><strong>One website at a time</strong><small>Each assistant is grounded in its own workspace.</small></span></div>
  </aside>;
}
