"use client";

import { useEffect, useRef, useState } from "react";

type PollOptions<T> = {
  intervalMs: number;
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
  const requestRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (!disposed && !stoppedRef.current && document.visibilityState === "visible")
        timer = setTimeout(run, intervalMs);
    };
    const run = async () => {
      if (disposed || stoppedRef.current || document.visibilityState !== "visible" || requestRef.current) return;
      const controller = new AbortController();
      requestRef.current = controller;
      try {
        const next = await load(controller.signal);
        if (disposed) return;
        const serialized = JSON.stringify(next);
        if (serializedRef.current !== serialized) {
          serializedRef.current = serialized;
          valueRef.current = next;
          setValue(next);
        }
        if (stopWhen?.(next)) stoppedRef.current = true;
      } catch {
        // Keep the last good value; transient network failures are recoverable.
      } finally {
        requestRef.current = null;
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
      if (timer) clearTimeout(timer);
      requestRef.current?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, intervalMs, load, stopWhen]);

  return value;
}
