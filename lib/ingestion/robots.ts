import { PermanentIngestionError } from "./jobs";
import { fetchSafe, SafeFetchError, WorkInterruptionError, type FetchSafeOptions } from "./fetch-safe";

export type RobotsRule = { userAgent: string; allow: boolean; path: string };
export type RobotsPolicy = { rules: RobotsRule[]; sitemaps: string[] };
export type RobotsResult = RobotsPolicy & { allowed: boolean };
const CRAWLER_USER_AGENT = "WebAgentSaaSCrawler";
const MAX_ROBOTS_ATTEMPTS = 3;

export function parseRobotsBody(body: string): RobotsPolicy {
  const rules: RobotsRule[] = [];
  const sitemaps: string[] = [];
  let agents: string[] = [];
  let groupRules: Array<{ allow: boolean; path: string }> = [];
  let hasDirectives = false;

  const finishGroup = () => {
    for (const userAgent of agents) for (const rule of groupRules)
      rules.push({ userAgent, ...rule });
    agents = [];
    groupRules = [];
    hasDirectives = false;
  };

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (hasDirectives) finishGroup();
      if (value) agents.push(value.toLowerCase());
      continue;
    }
    if ((key === "allow" || key === "disallow") && agents.length && value) {
      hasDirectives = true;
      groupRules.push({ allow: key === "allow", path: value });
    }
  }
  finishGroup();
  return { rules, sitemaps: [...new Set(sitemaps)] };
}

function pathMatches(pattern: string, target: string) {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = new RegExp(`^${body.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ".*"}`);
  return regex.test(target);
}

export function isAllowedByRobots(rules: RobotsRule[], path: string, crawlerName = CRAWLER_USER_AGENT): boolean {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const matchingAgents = rules.map((rule) => rule.userAgent)
    .filter((agent) => agent !== "*" && crawlerName.toLowerCase().includes(agent))
    .sort((a, b) => b.length - a.length);
  const selectedAgent = matchingAgents[0];
  const applicable = rules.filter((rule) => selectedAgent
    ? rule.userAgent === selectedAgent
    : rule.userAgent === "*");
  const matches = applicable.filter((rule) => pathMatches(rule.path, normalizedPath));
  if (!matches.length) return true;
  const specificity = (value: string) => value.replace(/[\*$]/g, "").length;
  const longest = Math.max(...matches.map((rule) => specificity(rule.path)));
  return matches.filter((rule) => specificity(rule.path) === longest).some((rule) => rule.allow);
}

function waitBeforeRetry(delayMs: number, options: FetchSafeOptions) {
  if (options.signal?.aborted) return Promise.reject(new WorkInterruptionError());
  if (options.deadlineAt !== undefined && Date.now() + delayMs >= options.deadlineAt)
    return Promise.reject(new WorkInterruptionError("Ingestion work deadline reached during robots retry"));
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(done, delayMs);
    function done() {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      reject(new WorkInterruptionError());
    }
    options.signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function readRobots(origin: string, path = "/", options: FetchSafeOptions = {}): Promise<RobotsResult> {
  let policy: RobotsPolicy | undefined;
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ROBOTS_ATTEMPTS; attempt++) {
    try {
      const { body } = await fetchSafe(`${origin}/robots.txt`, origin, options);
      policy = parseRobotsBody(body);
      break;
    } catch (error) {
      if (error instanceof WorkInterruptionError || options.signal?.aborted) throw new WorkInterruptionError();
      if (error instanceof SafeFetchError && error.status === 404) {
        policy = { rules: [], sitemaps: [] };
        break;
      }
      if (error instanceof SafeFetchError && error.status !== undefined && error.status < 500 && error.status !== 408 && error.status !== 429)
        throw new PermanentIngestionError(`robots.txt policy unavailable (HTTP ${error.status})`);
      lastError = error;
      if (attempt < MAX_ROBOTS_ATTEMPTS) await waitBeforeRetry(150 * 2 ** (attempt - 1), options);
    }
  }
  if (!policy) throw lastError instanceof Error ? lastError : new Error("robots.txt request failed");
  return { ...policy, allowed: isAllowedByRobots(policy.rules, path) };
}

export function allowsByRobots(rules: RobotsRule[], path: string) {
  return isAllowedByRobots(rules, path);
}
