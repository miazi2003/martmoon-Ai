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
  const productionRuntime = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  const requested = process.env.INGESTION_RENDERING_ENABLED === "true";
  if (requested && !productionRuntime)
    throw new Error("Rendering is disabled until a renderer can pin and validate every destination");
  return {
    // Both local Chromium and the placeholder remote adapter remain unavailable
    // until a separately secured renderer can enforce address pinning.
    enabled: false,
    mode: mode === "remote" ? "remote" : "local",
    endpoint: process.env.INGESTION_RENDERING_ENDPOINT?.trim() || undefined,
    timeoutMs: bounded("INGESTION_RENDER_TIMEOUT_MS", 15_000, 120_000),
    maxPages: bounded("INGESTION_RENDER_MAX_PAGES", 20, 500),
    maxResponseBytes: bounded("INGESTION_RENDER_MAX_RESPONSE_BYTES", 2_000_000, 20_000_000),
    settleMs: bounded("INGESTION_RENDER_SETTLE_MS", 1_500, 30_000),
  };
}
