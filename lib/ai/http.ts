import { AIProviderError } from "./errors";

export async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  provider: string,
  timeoutMs = 30_000,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(input, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
    if (!response.ok) {
      throw new AIProviderError(
        `AI provider request failed with status ${response.status}`,
        provider,
        response.status,
      );
    }
    return response;
  } catch (error) {
    if (error instanceof AIProviderError) throw error;
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "AI provider request timed out"
        : "AI provider request failed";
    throw new AIProviderError(message, provider, undefined, { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}
