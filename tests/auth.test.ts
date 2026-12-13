import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../lib/auth/password";
import { createSessionValue, readSessionValue } from "../lib/auth/session";

describe("authentication primitives", () => {
  it("hashes passwords without storing plaintext and verifies them", async () => {
    const encoded = await hashPassword("correct horse battery staple");
    expect(encoded).not.toContain("correct horse");
    await expect(
      verifyPassword("correct horse battery staple", encoded),
    ).resolves.toBe(true);
    await expect(verifyPassword("wrong password", encoded)).resolves.toBe(
      false,
    );
  });

  it("signs, expires, and rejects tampered sessions", () => {
    process.env.SESSION_SECRET =
      "test-session-secret-with-at-least-32-characters";
    const now = 1_700_000_000_000;
    const value = createSessionValue("user-1", now);
    expect(readSessionValue(value, now)).toBe("user-1");
    expect(readSessionValue(value, now + 8 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(readSessionValue(`${value}x`, now)).toBeNull();
  });
});
