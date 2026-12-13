# Security model

- Passwords use Node scrypt; plaintext passwords are never stored.
- Sessions are signed HTTP-only, SameSite cookies with seven-day expiry.
- Dashboard mutations check the request Origin when browsers provide it.
- Direct API keys are random secrets stored only as SHA-256 hashes and shown once.
- Widget tokens are separate HMAC-signed website/user tokens with 30-day expiry.
- Widget requests require exact website-origin validation and rate limiting.
- Website URLs reject private DNS/IP ranges; redirects are independently
  validated and outbound connections use the validated IP.
- SQL input is parameterized, including vector and quota values.
- Retrieval scopes documents by authenticated user and website.
- Plan assignment has no public endpoint; only server-side admin code can call
  `assignPlanByAdmin`.

Remaining production hardening includes shared rate limits, a durable crawl
queue, server-side session revocation, and persisted multi-origin allowlists.

Browser rendering is not enabled by default. The local renderer blocks unsafe
protocols, cross-origin requests, WebSockets, service workers, private/internal
addresses, and redirects that fail the existing URL safety checks. Playwright
request interception is defense-in-depth, not complete network isolation:
production browser workers require network-level egress restrictions or a
secure proxy that blocks private ranges, DNS rebinding, and cloud metadata
endpoints. CAPTCHA, authentication, Cloudflare, and anti-bot challenges are not
bypassed.
