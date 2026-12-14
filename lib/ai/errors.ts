export class AIProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly status?: number,
    options?: ErrorOptions,
    metadata?: { providerCode?: number; providerStatus?: string },
  ) {
    super(message, options);
    this.name = "AIProviderError";
    this.providerCode = metadata?.providerCode;
    this.providerStatus = metadata?.providerStatus;
  }
  readonly providerCode?: number;
  readonly providerStatus?: string;
  category?: "timeout" | "network" | "http" | "invalid_response" | "validation";
  safeCode?: string;
}

type ErrorLike = {
  code?: unknown;
  status?: unknown;
  response?: { status?: unknown };
  error?: { code?: unknown; status?: unknown };
};

export function classifyProviderError(error: unknown): {
  httpStatus?: number;
  providerCode?: number;
  providerStatus?: string;
} {
  const value = (error ?? {}) as ErrorLike;
  const nested = (value.error ?? {}) as ErrorLike;
  const httpStatus = [value.status, value.response?.status, nested.code].find(
    (item): item is number => typeof item === "number" && Number.isInteger(item),
  );
  const providerCode = [value.code, nested.code].find(
    (item): item is number => typeof item === "number" && Number.isInteger(item),
  );
  const providerStatus = [value.status, nested.status].find(
    (item): item is string => typeof item === "string" && item.length <= 80,
  );
  return { httpStatus, providerCode, providerStatus };
}

export class AIConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AIConfigurationError";
  }
}
