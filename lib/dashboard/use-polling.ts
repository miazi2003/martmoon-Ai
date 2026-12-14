"use client";

import { useEffect, useRef, useState } from "react";
import { tracePolling } from "./polling-diagnostics";

type PollOptions<T> = {
  intervalMs: number | ((value: T) => number);
  enabled?: boolean;
  stopWhen?: (value: T) => boolean;
};

export function usePolling<T>(
  load: (signal: AbortSignal) => Promise<T>,
  initialValue: T,
  { intervalMs, enabled = true, stopWhen }: PollOptions<T>,
) {
  const [value, setValue] = useState(initialValue);
  const valueRef = useRef(initialValue);
  const serializedRef = useRef(JSON.stringify(initialValue));
  const stoppedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    tracePolling("effect-start", { visibility: document.visibilityState });
    let disposed = false;
    let request: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (!disposed && !stoppedRef.current && document.visibilityState === "visible") {
        const delay =
          typeof intervalMs === "function"
            ? intervalMs(valueRef.current)
            : intervalMs;
        tracePolling("scheduled", { delay });
        timer = setTimeout(() => { tracePolling("timer-fired"); void run(); }, delay);
      }
    };
    const run = async () => {
      if (disposed || stoppedRef.current || document.visibilityState !== "visible" || request) return;
      const controller = new AbortController();
      request = controller;
      tracePolling("request-start");
      try {
        const next = await load(controller.signal);
        if (disposed) { tracePolling("discard-disposed"); return; }
        const serialized = JSON.stringify(next);
        if (serializedRef.current !== serialized) {
          serializedRef.current = serialized;
          valueRef.current = next;
          tracePolling("set-state");
          setValue(next);
        }
        if (stopWhen?.(next)) stoppedRef.current = true;
      } catch {
        tracePolling("request-failed", { aborted: controller.signal.aborted });
        // Keep the last good value; transient network failures are recoverable.
      } finally {
        request = null;
        tracePolling("request-end");
        schedule();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void run();
      } else if (timer) clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", onVisibility);
    void run();
    return () => {
      disposed = true;
      tracePolling("effect-stop");
      if (timer) clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, intervalMs, load, stopWhen]);

  return value;
}
