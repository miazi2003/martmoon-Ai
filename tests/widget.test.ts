import { describe, expect, it } from "vitest";
import { createWidgetToken, verifyWidgetToken } from "../lib/widget/token";
import { originAllowed } from "../lib/widget/origin";
import { allowWidgetRequest } from "../lib/widget/rate-limit";
import { sameOriginMutation } from "../lib/security/same-origin";
import { GET as getWidgetScript } from "../app/widget.js/route";

describe("widget security", () => {
  it("omits conversationId initially and includes it for later messages", async () => {
    const response = await getWidgetScript();
    const script = await response.text();

    expect(script).toContain(
      "body:JSON.stringify({question:q,...(cid?{conversationId:cid}: {})})",
    );
    expect(script).not.toContain(
      "body:JSON.stringify({question:q,conversationId:cid})",
    );
  });

  it("renders assistant answers without source labels or URLs", async () => {
    const response = await getWidgetScript();
    const script = await response.text();

    expect(script).not.toContain("Sources:");
    expect(script).not.toContain("createElement('small')");
  });

  it("signs tokens to a website and rejects tampering or wrong scope", () => {
    process.env.WIDGET_TOKEN_SECRET =
      "widget-test-secret-with-at-least-32-characters";
    const token = createWidgetToken("site-1", "user-1", 1_700_000_000_000);
    expect(verifyWidgetToken(token, "site-1", 1_700_000_000_000)).toEqual({
      websiteId: "site-1",
      userId: "user-1",
    });
    expect(verifyWidgetToken(token, "site-2", 1_700_000_000_000)).toBeNull();
    expect(
      verifyWidgetToken(`${token}x`, "site-1", 1_700_000_000_000),
    ).toBeNull();
  });

  it("enforces website origin validation", () => {
    expect(
      originAllowed(
        new Request("https://app.example.test/api", {
          headers: { origin: "https://customer.example" },
        }),
        "https://customer.example/home",
      ),
    ).toBe(true);
    expect(
      originAllowed(
        new Request("https://app.example.test/api", {
          headers: { origin: "https://other.example" },
        }),
        "https://customer.example/home",
      ),
    ).toBe(false);
    expect(
      originAllowed(
        new Request("https://app.example.test/api"),
        "https://customer.example/home",
      ),
    ).toBe(false);
  });

  it("limits repeated widget requests", () => {
    const key = `test-${Date.now()}`;
    expect(allowWidgetRequest(key)).toBe(true);
    for (let index = 1; index < 30; index += 1) allowWidgetRequest(key);
    expect(allowWidgetRequest(key)).toBe(false);
  });

  it("rejects cross-origin cookie mutations", () => {
    expect(sameOriginMutation(new Request("https://app.test/api", { method: "POST", headers: { origin: "https://evil.test" } }))).toBe(false);
    expect(sameOriginMutation(new Request("https://app.test/api", { method: "POST", headers: { origin: "https://app.test" } }))).toBe(true);
  });
});
