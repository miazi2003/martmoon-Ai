export type BrowserRenderRequest = {
  url: string;
  origin: string;
  timeoutMs: number;
  maxResponseBytes: number;
  maxRequests: number;
  maxTotalResponseBytes: number;
  settleMs: number;
  deadlineAt?: number;
  signal?: AbortSignal;
  allowUrl: (url: URL) => boolean;
};

export type BrowserRenderDiagnostics = {
  navigationSucceeded: boolean;
  settleCompleted: boolean;
  settleDeadlineReached: boolean;
  elapsedMs: number;
  renderedHtmlBytes: number;
};

export type BrowserRenderResult = {
  url: string;
  html: string;
  diagnostics?: BrowserRenderDiagnostics;
};

export interface BrowserRenderer {
  render(request: BrowserRenderRequest): Promise<BrowserRenderResult>;
  close?(): Promise<void>;
}
