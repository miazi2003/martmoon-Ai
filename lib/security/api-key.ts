import { createHash } from "node:crypto";
import { prisma } from "../db";

export async function authenticateApiKey(value: string | null) {
  if (!value?.trim()) return null;
  const keyHash = createHash("sha256").update(value.trim()).digest("hex");
  const key = await prisma.apiKey.findUnique({ where: { keyHash } });
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt <= new Date()))
    return null;
  await prisma.apiKey.update({
    where: { id: key.id },
    data: { lastUsedAt: new Date() },
  });
  return key;
}
