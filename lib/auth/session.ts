import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "../db";

const COOKIE_NAME = "web_agent_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret(): string {
  const value = process.env.SESSION_SECRET?.trim();
  if (!value || value.length < 32)
    throw new Error(
      "SESSION_SECRET must be configured with at least 32 characters",
    );
  return value;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionValue(userId: string, now = Date.now()): string {
  const payload = `${userId}.${Math.floor(now / 1000) + MAX_AGE}`;
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
}

export function readSessionValue(
  value: string | undefined,
  now = Date.now(),
): string | null {
  if (!value) return null;
  const [encoded, signature] = value.split(".");
  if (!encoded || !signature) return null;
  let payload: string;
  try {
    payload = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const expected = sign(payload);
  if (
    signature.length !== expected.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  )
    return null;
  const [userId, expiry] = payload.split(".");
  if (!userId || !expiry || Number(expiry) < Math.floor(now / 1000))
    return null;
  return userId;
}

export async function getCurrentUser() {
  const value = (await cookies()).get(COOKIE_NAME)?.value;
  const userId = readSessionValue(value);
  if (!userId) return null;
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  });
}

export async function setSessionCookie(userId: string) {
  (await cookies()).set(COOKIE_NAME, createSessionValue(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  (await cookies()).set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
