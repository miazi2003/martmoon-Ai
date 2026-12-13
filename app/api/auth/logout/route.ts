import { clearSessionCookie } from "@/lib/auth/session";
import { sameOriginMutation } from "@/lib/security/same-origin";

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  await clearSessionCookie();
  return Response.json({ ok: true });
}
