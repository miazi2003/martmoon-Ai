import { describe, expect, it, vi } from "vitest";
import { logChatDiagnostic } from "../lib/observability/diagnostics";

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
});
