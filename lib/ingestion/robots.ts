import { fetchSafe } from "./fetch-safe";

export type RobotsResult = { allowed: boolean; sitemaps: string[]; error?: string };

export async function readRobots(origin: string, path = "/"): Promise<RobotsResult> {
  try {
    const { body } = await fetchSafe(`${origin}/robots.txt`, origin);
    let applies = false;
    const blocked: string[] = [];
    const sitemaps: string[] = [];
    for (const line of body.split(/\r?\n/)) {
      const [rawKey, ...rest] = line.split("#")[0].split(":");
      const key = rawKey?.trim().toLowerCase();
      const value = rest.join(":").trim();
      if (key === "user-agent") applies = value === "*";
      if (key === "disallow" && applies && value) blocked.push(value);
      if (key === "sitemap" && value) sitemaps.push(value);
    }
    return { allowed: !blocked.some((rule) => path.startsWith(rule)), sitemaps };
  } catch (error) {
    return { allowed: true, sitemaps: [], error: error instanceof Error ? error.message.slice(0, 120) : "robots fetch failed" };
  }
}

export async function allowsByRobots(origin: string, path: string) {
  return (await readRobots(origin, path)).allowed;
}
