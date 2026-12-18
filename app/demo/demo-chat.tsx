"use client";

import Image from "next/image";
import { useState } from "react";

type ChatResult = {
  conversationId: string;
  answer: string;
  provider: string;
  model: string;
  sources: string[];
};

export function DemoChat({ variant = "standard" }: { variant?: "standard" | "landing" }) {
  const landing = variant === "landing";
  const [question, setQuestion] = useState("");
  const [conversationId, setConversationId] = useState<string>();
  const [result, setResult] = useState<ChatResult>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !question.trim()) return;
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/demo/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, conversationId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Demo chat is temporarily unavailable");
      setResult(body as ChatResult);
      setConversationId(body.conversationId);
      setQuestion("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Demo chat is temporarily unavailable");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={`panel demo-chat${landing ? " landing-demo-chat" : ""}`} aria-label="Example Domain chatbot demo">
      {landing && <div className="landing-chat-header"><span className="landing-chat-avatar"><Image src="/martmoon-logo.png" alt="MARTMOON AI" width={38} height={38} className="landing-chat-logo" /></span><span className="landing-chat-identity"><strong>Example Domain assistant</strong><small>Answers grounded in website content</small></span><span className="landing-chat-live"><i /> Live demo</span></div>}
      {landing && <div className="landing-demo-prompt"><span>TRY A QUESTION</span><button type="button" onClick={() => setQuestion("What is Example Domain used for?")}>What is Example Domain used for?</button></div>}
      <form className={`demo-chat-form${landing ? " landing-demo-chat-form" : ""}`} onSubmit={submit}>
        <label className="field-group">
          <span className="field-label">{landing ? "Ask the assistant" : "Ask about Example Domain"}</span>
          <textarea
            className={`field demo-question${landing ? " landing-demo-question" : ""}`}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={2_000}
            required
            rows={landing ? 2 : 4}
            placeholder={landing ? "Ask a question about this website…" : "What is this domain intended for?"}
          />
        </label>
        <button className={`button${landing ? " landing-demo-submit" : ""}`} type="submit" disabled={pending || !question.trim()} aria-label={pending ? "Waiting for an answer" : "Ask the assistant"}>
          {pending ? "Thinking…" : "Ask the assistant"}
        </button>
      </form>
      <div aria-live="polite" className="demo-chat-response">
        {error && <p className="demo-chat-error">{error}</p>}
        {result && <>
          <p className="eyebrow">{result.provider} · {result.model}</p>
          <p className="demo-chat-answer">{result.answer}</p>
          {result.sources.length > 0 && <p className="demo-chat-source">Source: <a href={result.sources[0]} target="_blank" rel="noreferrer">{new URL(result.sources[0]).hostname}</a></p>}
        </>}
      </div>
    </section>
  );
}
