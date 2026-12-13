import { fetchSafe } from "./fetch-safe";

export async function allowsByRobots(
  origin: string,
  path: string,
): Promise<boolean> {
  try {
    const { body } = await fetchSafe(`${origin}/robots.txt`, origin);
    let applies = false;
    let blocked: string[] = [];
    for (const line of body.split(/\r?\n/)) {
      const [rawKey, rawValue] = line.split("#")[0].split(":", 2);
      const key = rawKey?.trim().toLowerCase();
      const value = rawValue?.trim();
      if (key === "user-agent") {
        applies = value === "*";
        if (applies) blocked = [];
      }
      if (applies && key === "disallow" && value) blocked.push(value);
    }
    return !blocked.some((rule) => path.startsWith(rule));
  } catch {
    return true;
  }
}
