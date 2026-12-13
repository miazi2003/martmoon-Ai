import { createHash, randomBytes } from "node:crypto";

export function generateApiKey() {
  const secret = `wa_live_${randomBytes(32).toString("base64url")}`;
  return {
    secret,
    keyPrefix: secret.slice(0, 16),
    keyHash: createHash("sha256").update(secret).digest("hex"),
  };
}
