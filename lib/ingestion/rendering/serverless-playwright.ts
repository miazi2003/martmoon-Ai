import type { BrowserRenderer } from "./interface";
import { SecurePlaywrightRenderer } from "./playwright-renderer";

export class ServerlessPlaywrightRenderer extends SecurePlaywrightRenderer implements BrowserRenderer {
  constructor() {
    super(true);
  }
}
