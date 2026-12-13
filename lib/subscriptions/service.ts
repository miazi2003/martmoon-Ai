import { prisma } from "../db";
import { getPlan, type PlanCode, type PlanDefinition } from "./plans";

export async function getEffectivePlan(
  userId: string,
  now = new Date(),
): Promise<PlanDefinition> {
  const subscription = await prisma.subscription.findUnique({
    where: { userId },
  });
  if (
    !subscription ||
    subscription.status !== "ACTIVE" ||
    (subscription.expiresAt && subscription.expiresAt <= now) ||
    subscription.cancelledAt
  )
    return getPlan("FREE");
  const plan = getPlan(subscription.plan as PlanCode);
  return plan.active ? plan : getPlan("FREE");
}

export async function assignPlanByAdmin(
  userId: string,
  plan: PlanCode,
  expiresAt?: Date | null,
) {
  if (plan !== "FREE" && !getPlan(plan).active)
    throw new Error("Plan is unavailable");
  return prisma.subscription.upsert({
    where: { userId },
    create: { userId, plan, status: "ACTIVE", expiresAt: expiresAt || null },
    update: {
      plan,
      status: "ACTIVE",
      startedAt: new Date(),
      expiresAt: expiresAt || null,
      cancelledAt: null,
    },
  });
}
