export function getPublicAppUrl() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  if (!configured) {
    if (isProduction) throw new Error("NEXT_PUBLIC_APP_URL must be configured in production");
    return "http://localhost:3000";
  }

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("NEXT_PUBLIC_APP_URL must be a valid absolute URL");
  }
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error("NEXT_PUBLIC_APP_URL must use HTTP or HTTPS");
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isProduction && (
    url.protocol !== "https:" ||
    hostname === "localhost" || hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" || hostname === "::1"
  ))
    throw new Error("NEXT_PUBLIC_APP_URL must be a public HTTPS URL in production");
  return url.origin;
}
