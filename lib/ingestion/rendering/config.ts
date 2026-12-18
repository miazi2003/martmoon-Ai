export type RenderingConfig = {
  enabled: boolean;
  mode: "local" | "serverless";
  timeoutMs: number;
  maxPages: number;
  maxResponseBytes: number;
  maxRequests: number;
  maxTotalResponseBytes: number;
  settleMs: number;
};

function bounded(name: string, fallback: number, max: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 && value <= max ? value : fallback;
}

export function getRenderingConfig(): RenderingConfig {
  const mode = process.env.INGESTION_RENDERING_MODE?.trim().toLowerCase();
  const serverlessRuntime = process.env.VERCEL === "1";
  const requested = process.env.INGESTION_RENDERING_ENABLED?.trim().toLowerCase();
  const enabled = requested === "false" ? false : requested === "true" || serverlessRuntime;
  return {
    // Vercel uses the bundled Linux Chromium. Local workers retain the
    // developer's Playwright installation. Rendering only starts for weak HTML.
    enabled,
    mode: mode === "local" && !serverlessRuntime ? "local" : serverlessRuntime ? "serverless" : "local",
    timeoutMs: bounded("INGESTION_RENDER_TIMEOUT_MS", 15_000, 120_000),
    maxPages: bounded("INGESTION_RENDER_MAX_PAGES", 20, 500),
    maxResponseBytes: bounded("INGESTION_RENDER_MAX_RESPONSE_BYTES", 2_000_000, 20_000_000),
    maxRequests: bounded("INGESTION_RENDER_MAX_REQUESTS", 32, 100),
    maxTotalResponseBytes: bounded("INGESTION_RENDER_MAX_TOTAL_RESPONSE_BYTES", 8_000_000, 30_000_000),
    settleMs: bounded("INGESTION_RENDER_SETTLE_MS", 1_500, 30_000),
  };
}
