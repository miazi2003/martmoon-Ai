export type BrowserRenderRequest = {
  url: string;
  origin: string;
  timeoutMs: number;
  maxResponseBytes: number;
};

export type BrowserRenderResult = {
  url: string;
  html: string;
};

export interface BrowserRenderer {
  render(request: BrowserRenderRequest): Promise<BrowserRenderResult>;
  close?(): Promise<void>;
}
