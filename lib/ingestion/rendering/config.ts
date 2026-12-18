export type RenderingConfig = {
  enabled: boolean;
  mode: "local" | "remote";
  endpoint?: string;
  timeoutMs: number;
  maxPages: number;
  maxResponseBytes: number;
  settleMs: number;
};

function bounded(name: string, fallback: number, max: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 && value <= max ? value : fallback;
}

export function getRenderingConfig(): RenderingConfig {
  const mode = process.env.INGESTION_RENDERING_MODE?.trim().toLowerCase();
  return {
    // Local Chromium is available only as an explicit development opt-in.
    // Production rendering requires a separately secured renderer service.
    enabled:
      process.env.NODE_ENV !== "production" &&
      process.env.VERCEL !== "1" &&
      process.env.INGESTION_RENDERING_ENABLED === "true",
    mode: mode === "remote" ? "remote" : "local",
    endpoint: process.env.INGESTION_RENDERING_ENDPOINT?.trim() || undefined,
    timeoutMs: bounded("INGESTION_RENDER_TIMEOUT_MS", 15_000, 120_000),
    maxPages: bounded("INGESTION_RENDER_MAX_PAGES", 20, 500),
    maxResponseBytes: bounded("INGESTION_RENDER_MAX_RESPONSE_BYTES", 2_000_000, 20_000_000),
    settleMs: bounded("INGESTION_RENDER_SETTLE_MS", 1_500, 30_000),
  };
}
