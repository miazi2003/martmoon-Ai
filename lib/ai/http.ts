import { AIProviderError, type GeminiQuotaCategory } from "./errors";

const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1_000;

function durationMs(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0)
    return Math.min(MAX_RETRY_AFTER_MS, value);
  if (typeof value !== "string") return undefined;
  const seconds = value.trim().match(/^(\d+(?:\.\d+)?)\s*s$/i);
  if (seconds) return Math.min(MAX_RETRY_AFTER_MS, Number(seconds[1]) * 1_000);
  const numericSeconds = value.trim().match(/^\d+(?:\.\d+)?$/);
  if (numericSeconds) return Math.min(MAX_RETRY_AFTER_MS, Number(value) * 1_000);
  return undefined;
}

function retryDelayFromBody(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ["retryDelay", "retry_after", "retryAfter"]) {
    const delay = durationMs(record[key]);
    if (delay !== undefined) return delay;
  }
  if (typeof record.message === "string") {
    const match = record.message.match(/retry(?:\s+in)?\s+(\d+(?:\.\d+)?)\s*s/i);
    if (match) return Math.min(MAX_RETRY_AFTER_MS, Number(match[1]) * 1_000);
  }
  for (const child of Object.values(record)) {
    const delay = retryDelayFromBody(child);
    if (delay !== undefined) return delay;
  }
  return undefined;
}

function collectStrings(value: unknown, output: string[] = []): string[] {
  if (typeof value === "string") output.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, output);
  else if (value && typeof value === "object") for (const item of Object.values(value)) collectStrings(item, output);
  return output;
}

function providerErrorMetadata(body: unknown): { providerStatus?: string; quotaCategory: GeminiQuotaCategory } {
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const error = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : record;
  const rawStatus = error.status;
  const providerStatus = typeof rawStatus === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(rawStatus) ? rawStatus : undefined;
  const evidence = collectStrings(error).join(" ").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  let quotaCategory: GeminiQuotaCategory = "unknown";
  if (/billing|payment|credit_card|insufficient_credit|billing_not_enabled/.test(evidence)) quotaCategory = "billing";
  else if (/input_tokens_per_model_per_minute|tokens?_per_minute|tokensperminute|(?:^|_)tpm(?:_|$)/.test(evidence)) quotaCategory = "tokens_per_minute";
  else if (/requests?_per_minute|requestsperminute|per_minute.*request|(?:^|_)rpm(?:_|$)/.test(evidence)) quotaCategory = "requests_per_minute";
  else if (/requests?_per_day|requestsperday|per_day.*request|daily.*quota/.test(evidence)) quotaCategory = "requests_per_day";
  else if (/quota|rate_limit|exceeded/.test(evidence)) quotaCategory = "other_quota";
  return { providerStatus, quotaCategory };
}

async function responseErrorDetails(response: Response): Promise<{ retryAfterMs?: number; providerStatus?: string; quotaCategory: GeminiQuotaCategory }> {
  let body: unknown;
  try { body = await response.clone().json(); } catch { /* provider may return an empty or non-JSON error body */ }
  const metadata = providerErrorMetadata(body);
  const retryAfter = response.headers.get("retry-after")?.trim();
  if (retryAfter) {
    const seconds = durationMs(retryAfter);
    if (seconds !== undefined) return { retryAfterMs: seconds, ...metadata };
    const dateMs = Date.parse(retryAfter);
    if (Number.isFinite(dateMs)) return { retryAfterMs: Math.min(MAX_RETRY_AFTER_MS, Math.max(0, dateMs - Date.now())), ...metadata };
  }
  return { retryAfterMs: retryDelayFromBody(body), ...metadata };
}

export async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  provider: string,
  timeoutMs = 30_000,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  try {
    const response = await fetch(input, {
      ...init,
      signal,
    });
    if (!response.ok) {
      const details = await responseErrorDetails(response);
      const error = new AIProviderError(
        `AI provider request failed with status ${response.status}`,
        provider,
        response.status,
        undefined,
        details,
      );
      error.category = "http";
      error.safeCode = `HTTP_${response.status}`;
      error.retryAfterMs = details.retryAfterMs;
      throw error;
    }
    return response;
  } catch (error) {
    if (error instanceof AIProviderError) throw error;
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "AI provider request timed out"
        : "AI provider request failed";
    const wrapped = new AIProviderError(message, provider, undefined, { cause: error });
    wrapped.category = error instanceof Error && error.name === "AbortError" ? "timeout" : "network";
    wrapped.safeCode = wrapped.category === "timeout" ? "REQUEST_TIMEOUT" : "NETWORK_FAILURE";
    throw wrapped;
  } finally {
    clearTimeout(timeout);
  }
}
