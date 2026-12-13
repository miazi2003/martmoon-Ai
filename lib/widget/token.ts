import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE = 60 * 60 * 24 * 30;
function secret() {
  const value = process.env.WIDGET_TOKEN_SECRET?.trim();
  if (!value || value.length < 32)
    throw new Error(
      "WIDGET_TOKEN_SECRET must be configured with at least 32 characters",
    );
  return value;
}
function signature(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createWidgetToken(
  websiteId: string,
  userId: string,
  now = Date.now(),
) {
  const payload = `${websiteId}.${userId}.${Math.floor(now / 1000) + MAX_AGE}`;
  return `${Buffer.from(payload).toString("base64url")}.${signature(payload)}`;
}
export function verifyWidgetToken(
  token: string | null,
  websiteId: string,
  now = Date.now(),
): { websiteId: string; userId: string } | null {
  if (!token) return null;
  const [encoded, provided] = token.split(".");
  if (!encoded || !provided) return null;
  let payload: string;
  try {
    payload = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const expected = signature(payload);
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  )
    return null;
  const [tokenWebsiteId, userId, expiry] = payload.split(".");
  if (
    tokenWebsiteId !== websiteId ||
    !userId ||
    !expiry ||
    Number(expiry) < Math.floor(now / 1000)
  )
    return null;
  return { websiteId: tokenWebsiteId, userId };
}
