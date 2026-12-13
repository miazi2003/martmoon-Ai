export function originAllowed(request: Request, websiteUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  try {
    return new URL(origin).origin === new URL(websiteUrl).origin;
  } catch {
    return false;
  }
}
