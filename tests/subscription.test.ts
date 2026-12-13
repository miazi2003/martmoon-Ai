import { describe, expect, it } from "vitest";
import { getAvailablePlans, getPlan } from "../lib/subscriptions/plans";

describe("subscription plans", () => {
  it("keeps FREE available with centralized defaults", () => {
    const plan = getPlan("FREE");
    expect(plan.code).toBe("FREE");
    expect(plan.dailyRequests).toBeGreaterThan(0);
    expect(plan.monthlyRequests).toBeGreaterThan(plan.dailyRequests);
  });
  it("does not let inactive plans appear as upgrade options", () => {
    const previous = process.env.PLAN_PRO_ACTIVE;
    process.env.PLAN_PRO_ACTIVE = "false";
    expect(getAvailablePlans().some((plan) => plan.code === "PRO")).toBe(false);
    if (previous === undefined) delete process.env.PLAN_PRO_ACTIVE;
    else process.env.PLAN_PRO_ACTIVE = previous;
  });
  it("represents unavailable token limits as null", () => {
    const plan = getPlan("FREE");
    expect(plan.dailyTokens).toBeNull();
    expect(plan.monthlyTokens).toBeNull();
  });
});
