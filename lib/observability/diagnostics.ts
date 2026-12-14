type DiagnosticError = {
  name: string;
  message: string;
  status?: number;
  providerCode?: number;
  providerStatus?: string;
};

function sanitizeMessage(message: string): string {
  return message
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
    .replace(/(api[_-]?key|token|secret|password)=?[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b(api[_-]?key|token|secret|password)\b/gi, "[redacted]")
    .replace(/https?:\/\/[^\s]+/gi, "[url redacted]")
    .slice(0, 240);
}

export function logChatDiagnostic(
  operation: string,
  requestId: string,
  error: unknown,
  details: Record<string, unknown> = {},
): void {
  const value = error as Partial<DiagnosticError>;
  const record = {
    event: "chat_diagnostic",
    operation,
    requestId,
    errorName: typeof value?.name === "string" ? value.name : "UnknownError",
    errorMessage: sanitizeMessage(
      typeof value?.message === "string" ? value.message : "Unknown failure",
    ),
    ...(typeof value?.status === "number" ? { status: value.status } : {}),
    ...(typeof value?.providerCode === "number" ? { providerCode: value.providerCode } : {}),
    ...(typeof value?.providerStatus === "string" ? { providerStatus: value.providerStatus } : {}),
    ...details,
  };
  console.error(JSON.stringify(record));
}

export function logEmbeddingDiagnostic(jobId: string, model: string, stage: string, error: unknown): void {
  const value = error as { provider?: unknown; status?: unknown; safeCode?: unknown; category?: unknown };
  console.error(JSON.stringify({
    event: "embedding_diagnostic",
    jobId,
    provider: value?.provider === "freellmapi" ? "freellmapi" : "unknown",
    model: sanitizeMessage(model),
    stage,
    category: typeof value?.category === "string" ? value.category : "unexpected",
    ...(typeof value?.status === "number" ? { httpStatus: value.status } : {}),
    code: typeof value?.safeCode === "string" ? value.safeCode : "UNEXPECTED_ERROR",
  }));
}
