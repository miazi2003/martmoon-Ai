import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicAppUrl } from "../lib/app-url";

describe("public application URL", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("requires a configured public HTTPS URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://demo.example.test/");
    expect(getPublicAppUrl()).toBe("https://demo.example.test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    expect(() => getPublicAppUrl()).toThrow("public HTTPS URL");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(() => getPublicAppUrl()).toThrow("must be configured");
  });

  it("uses localhost only for local development when no public URL is configured", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(getPublicAppUrl()).toBe("http://localhost:3000");
  });
});
