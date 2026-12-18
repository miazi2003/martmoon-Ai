import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FreeModeNote } from "../app/dashboard/websites/free-mode-note";

describe("ingestion history Free Mode note", () => {
  it.each(["QUEUED", "RUNNING", "COMPLETED", "FAILED"])("shows beside the %s status", (status) => {
    const markup = renderToStaticMarkup(createElement("div", null,
      createElement("span", { className: `status crawl-status ${status.toLowerCase()}` }, status),
      createElement(FreeModeNote),
    ));

    expect(markup).toContain(`class="status crawl-status ${status.toLowerCase()}"`);
    expect(markup).toContain("Free Mode — Hosted on Vercel Free Plan. Processing may take 15–30 minutes.");
    expect(markup.indexOf("crawl-free-mode")).toBeGreaterThan(markup.indexOf(status));
  });
});
