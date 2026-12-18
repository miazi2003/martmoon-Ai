import type { BrowserRenderer } from "./interface";
import { SecurePlaywrightRenderer } from "./playwright-renderer";

export { waitForDomStability } from "./dom-stability";

export class LocalPlaywrightRenderer extends SecurePlaywrightRenderer implements BrowserRenderer {
  constructor() {
    super(false);
  }
}
