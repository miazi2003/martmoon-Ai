import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { setSessionCookie } from "@/lib/auth/session";
import { authSchema } from "@/lib/auth/validation";

export async function POST(request: Request) {
  const parsed = authSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Enter a valid email and password of at least 8 characters" },
      { status: 400 },
    );
  const email = parsed.data.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } }))
    return Response.json(
      { error: "Unable to create account with those details" },
      { status: 409 },
    );
  const user = await prisma.user.create({
    data: {
      email,
      name: parsed.data.name,
      passwordHash: await hashPassword(parsed.data.password),
      subscription: { create: { plan: "FREE", status: "ACTIVE" } },
    },
    select: { id: true, email: true, name: true },
  });
  await setSessionCookie(user.id);
  return Response.json({ user }, { status: 201 });
}
