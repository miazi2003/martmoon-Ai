import type { Page } from "playwright";
import type { BrowserRenderer, BrowserRenderRequest, BrowserRenderResult } from "./interface";

type SettleResult = { completed: boolean; deadlineReached: boolean };

export async function waitForDomStability(page: Page, settleMs: number, now = () => Date.now(), isNetworkQuiet = () => true): Promise<SettleResult> {
  const started = now();
  const deadline = started + settleMs;
  const minimumObservationMs = Math.min(300, settleMs);
  let previous = "";
  let stableSamples = 0;

  while (now() < deadline) {
    const signature = await page.evaluate(() => {
      const root = document.documentElement;
      return `${root?.childElementCount ?? 0}:${root?.innerText?.length ?? 0}:${root?.outerHTML.length ?? 0}`;
    });
    if (signature === previous) stableSamples += 1;
    else stableSamples = 0;
    previous = signature;
    if (stableSamples >= 2 && now() - started >= minimumObservationMs && isNetworkQuiet()) return { completed: true, deadlineReached: false };
    await new Promise((resolve) => setTimeout(resolve, Math.min(100, Math.max(1, deadline - now()))));
  }
  return { completed: false, deadlineReached: true };
}

export class LocalPlaywrightRenderer implements BrowserRenderer {
  async render(_request: BrowserRenderRequest): Promise<BrowserRenderResult> {
    throw new Error("Local Playwright rendering is disabled until browser connections can be pinned to validated IP addresses");
  }
}
