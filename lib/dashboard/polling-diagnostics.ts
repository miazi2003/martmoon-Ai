// Temporary development tracing. Only pass lifecycle metadata, never payloads.
export function tracePolling(event: string, metadata: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === "development") {
    console.info("[dashboard-polling]", event, metadata);
  }
}
