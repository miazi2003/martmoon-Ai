import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DemoChat } from "../app/demo/demo-chat";

describe("homepage live demo", () => {
  it("reuses the real Example Domain chat with a suggested question", () => {
    const markup = renderToStaticMarkup(createElement(DemoChat, { variant: "landing" }));

    expect(markup).toContain("Example Domain assistant");
    expect(markup).toContain('alt="MARTMOON AI"');
    expect(markup).toContain("What is Example Domain used for?");
    expect(markup).toContain("Ask a question about this website");
    expect(markup).toContain("Ask the assistant");
  });
});
