import { afterEach, describe, expect, it, vi } from "vitest";

const { websiteFindFirst, answer, allow } = vi.hoisted(() => ({
  websiteFindFirst: vi.fn(),
  answer: vi.fn(),
  allow: vi.fn(),
}));

vi.mock("../lib/db", () => ({ prisma: { website: { findFirst: websiteFindFirst } } }));
vi.mock("../lib/chat/service", () => ({ answerWebsiteQuestionForTenant: answer }));
vi.mock("../lib/widget/rate-limit", () => ({ allowWidgetRequest: allow }));

import { POST } from "../app/api/demo/chat/route";

function request(body: unknown, origin = "https://app.example.com") {
  return new Request("https://app.example.com/api/demo/chat", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
    body: JSON.stringify(body),
  });
}

describe("public portfolio demo chat", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    websiteFindFirst.mockReset();
    answer.mockReset();
    allow.mockReset();
  });

  it("rejects cross-origin requests", async () => {
    vi.stubEnv("PORTFOLIO_DEMO_WEBSITE_ID", "site-1");
    vi.stubEnv("PORTFOLIO_DEMO_USER_ID", "user-1");
    const response = await POST(request({ question: "Hello" }, "https://attacker.example"));
    expect(response.status).toBe(403);
    expect(answer).not.toHaveBeenCalled();
  });

  it("uses only the configured demo tenant and website", async () => {
    vi.stubEnv("PORTFOLIO_DEMO_WEBSITE_ID", "site-1");
    vi.stubEnv("PORTFOLIO_DEMO_USER_ID", "user-1");
    websiteFindFirst.mockResolvedValue({ id: "site-1" });
    allow.mockReturnValue(true);
    answer.mockResolvedValue({ answer: "Grounded answer", provider: "gemini", model: "gemini-3.5-flash-lite", sources: [] });

    const response = await POST(request({ question: "Hello", websiteId: "another-site" }));
    expect(response.status).toBe(200);
    expect(websiteFindFirst).toHaveBeenCalledWith({ where: { id: "site-1", userId: "user-1" }, select: { id: true } });
    expect(answer).toHaveBeenCalledWith("user-1", "site-1", "Hello", undefined, expect.objectContaining({ source: "WIDGET" }));
  });

  it("does not answer if the configured tenant no longer owns the demo website", async () => {
    vi.stubEnv("PORTFOLIO_DEMO_WEBSITE_ID", "site-1");
    vi.stubEnv("PORTFOLIO_DEMO_USER_ID", "user-1");
    websiteFindFirst.mockResolvedValue(null);
    allow.mockReturnValue(true);

    const response = await POST(request({ question: "Hello" }));
    expect(response.status).toBe(503);
    expect(answer).not.toHaveBeenCalled();
  });
});
