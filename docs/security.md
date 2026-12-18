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

Remaining production hardening includes shared rate limits, server-side session
revocation, and persisted multi-origin allowlists.

When static HTML is insufficient, the renderer blocks cross-origin requests,
WebSockets, service workers, non-HTTP(S) URLs, and non-GET methods. Every
permitted browser HTTP request is intercepted and fetched by the existing safe
HTTP client, which validates DNS, rejects non-public addresses, revalidates
redirects, checks robots policy, and connects to the validated IP. Browser
responses are bounded by request count, per-response bytes, total bytes, and the
worker deadline. CAPTCHA, authentication, Cloudflare, and anti-bot challenges
are not bypassed; access denied by a target remains a crawl failure or skip,
according to the existing retry and status rules.
