import type { BrowserRenderer, BrowserRenderResult } from "./interface";

export class RemoteBrowserRenderer implements BrowserRenderer {
  constructor(private readonly endpoint: string) {}

  async render(): Promise<BrowserRenderResult> {
    throw new Error(`Remote browser renderer is not implemented for ${this.endpoint}`);
  }
}
