import { AIProviderError } from "./errors";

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
      const error = new AIProviderError(
        `AI provider request failed with status ${response.status}`,
        provider,
        response.status,
      );
      error.category = "http";
      error.safeCode = `HTTP_${response.status}`;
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
