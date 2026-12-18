import { describe, expect, it, vi } from "vitest";
import { logChatDiagnostic, logEmbeddingDiagnostic } from "../lib/observability/diagnostics";

describe("chat diagnostics", () => {
  it("logs only redacted structured provider diagnostics", () => {
    const error = Object.assign(new Error("Bearer secret https://private.test"), {
      name: "AIProviderError",
      status: 401,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    logChatDiagnostic("chat_provider", "request-1", error, {
      provider: "gemini",
      model: "gemini-2.5-flash",
    });

    const record = JSON.parse(String(spy.mock.calls[0][0]));
    expect(record).toMatchObject({
      event: "chat_diagnostic",
      operation: "chat_provider",
      requestId: "request-1",
      provider: "gemini",
      model: "gemini-2.5-flash",
      errorName: "AIProviderError",
      status: 401,
    });
    expect(record.errorMessage).not.toContain("secret");
    expect(record.errorMessage).not.toContain("private.test");
    spy.mockRestore();
  });

  it("logs safe Gemini quota category data without provider error text", () => {
    const error = Object.assign(new Error("private request data"), {
      provider: "gemini",
      status: 429,
      safeCode: "HTTP_429",
      category: "http",
      providerStatus: "RESOURCE_EXHAUSTED",
      quotaCategory: "tokens_per_minute",
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    logEmbeddingDiagnostic("job-1", "gemini-embedding-001", "embedding_request", error);

    const record = JSON.parse(String(spy.mock.calls[0][0]));
    expect(record).toMatchObject({ provider: "gemini", httpStatus: 429, providerStatus: "RESOURCE_EXHAUSTED", quotaCategory: "tokens_per_minute" });
    expect(JSON.stringify(record)).not.toContain("private request data");
    spy.mockRestore();
  });
});
