import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { setSessionCookie } from "@/lib/auth/session";
import { authSchema } from "@/lib/auth/validation";

export async function POST(request: Request) {
  const parsed = authSchema
    .pick({ email: true, password: true })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Invalid email or password" },
      { status: 400 },
    );
  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash)))
    return Response.json(
      { error: "Invalid email or password" },
      { status: 401 },
    );
  await setSessionCookie(user.id);
  return Response.json({
    user: { id: user.id, email: user.email, name: user.name },
  });
}
