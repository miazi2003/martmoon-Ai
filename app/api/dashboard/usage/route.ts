import { getCurrentUser } from "@/lib/auth/session";
import { usageSummary } from "@/lib/usage/service";
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json({ usage: await usageSummary(user.id) });
}
