import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { ApiKeyManager } from "./manager";
export const instant = false;
export default async function ApiKeysPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const [keys, websites] = await Promise.all([
    prisma.apiKey.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        websiteId: true,
        createdAt: true,
        revokedAt: true,
      },
    }),
    prisma.website.findMany({
      where: { userId: user.id },
      select: { id: true, name: true },
    }),
  ]);
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">DEVELOPER ACCESS</p>
          <h1>API keys</h1>
          <p className="muted">
            Create scoped keys for direct integrations. Secrets are shown once.
          </p>
        </div>
      </header>
      <ApiKeyManager
        websites={websites}
        initialKeys={keys.map((key) => ({
          ...key,
          createdAt: key.createdAt.toISOString(),
          revokedAt: key.revokedAt?.toISOString() || null,
        }))}
      />
    </>
  );
}
