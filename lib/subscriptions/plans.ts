export type PlanCode = "FREE" | "PRO" | "BUSINESS";
export type PlanDefinition = {
  code: PlanCode;
  name: string;
  description: string;
  active: boolean;
  dailyRequests: number;
  monthlyRequests: number;
  dailyTokens: number | null;
  monthlyTokens: number | null;
};
function numberEnv(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
function optionalNumberEnv(name: string, fallback: number | null) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
export function getPlan(code: PlanCode): PlanDefinition {
  if (code === "PRO")
    return {
      code,
      name: "Pro",
      description: "More room for growing website assistants.",
      active: process.env.PLAN_PRO_ACTIVE !== "false",
      dailyRequests: numberEnv("PLAN_PRO_DAILY_REQUEST_LIMIT", 1000),
      monthlyRequests: numberEnv("PLAN_PRO_MONTHLY_REQUEST_LIMIT", 30000),
      dailyTokens: optionalNumberEnv("PLAN_PRO_DAILY_TOKEN_LIMIT", null),
      monthlyTokens: optionalNumberEnv("PLAN_PRO_MONTHLY_TOKEN_LIMIT", null),
    };
  if (code === "BUSINESS")
    return {
      code,
      name: "Business",
      description: "Higher limits for teams and larger sites.",
      active: process.env.PLAN_BUSINESS_ACTIVE !== "false",
      dailyRequests: numberEnv("PLAN_BUSINESS_DAILY_REQUEST_LIMIT", 5000),
      monthlyRequests: numberEnv("PLAN_BUSINESS_MONTHLY_REQUEST_LIMIT", 150000),
      dailyTokens: optionalNumberEnv("PLAN_BUSINESS_DAILY_TOKEN_LIMIT", null),
      monthlyTokens: optionalNumberEnv(
        "PLAN_BUSINESS_MONTHLY_TOKEN_LIMIT",
        null,
      ),
    };
  return {
    code: "FREE",
    name: "Free",
    description: "A free starting plan for one website assistant.",
    active: true,
    dailyRequests: numberEnv(
      "PLAN_FREE_DAILY_REQUEST_LIMIT",
      numberEnv("USAGE_DAILY_REQUEST_LIMIT", 100),
    ),
    monthlyRequests: numberEnv(
      "PLAN_FREE_MONTHLY_REQUEST_LIMIT",
      numberEnv("USAGE_MONTHLY_REQUEST_LIMIT", 3000),
    ),
    dailyTokens: optionalNumberEnv("PLAN_FREE_DAILY_TOKEN_LIMIT", null),
    monthlyTokens: optionalNumberEnv("PLAN_FREE_MONTHLY_TOKEN_LIMIT", null),
  };
}
export function getAvailablePlans() {
  return (["FREE", "PRO", "BUSINESS"] as PlanCode[])
    .map(getPlan)
    .filter((plan) => plan.active);
}
