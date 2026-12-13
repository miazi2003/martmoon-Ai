# Subscription and quota foundation

Plans are defined centrally in `lib/subscriptions/plans.ts`. The FREE, PRO, and
BUSINESS limits can be overridden with `PLAN_<CODE>_...` environment variables.
No prices or payment provider are implied.

New registrations create an ACTIVE FREE `Subscription`. Existing users without
a subscription, expired subscriptions, cancelled subscriptions, and inactive
plans fall back to FREE at quota-check time. Usage history is never reset when
a plan changes.

Quota reservation happens inside an atomic PostgreSQL transaction before
retrieval or LLM work. Daily and monthly periods start at UTC midnight and
month-start. A unique request ID makes reservation idempotent. Successful
requests become `SUCCESS`; provider/processing errors become `FAILED` and
release the reserved request count; exhausted limits become `REJECTED_QUOTA`.
Provider token counts remain NULL when unavailable.

Only server-side administrative code may call `assignPlanByAdmin` in
`lib/subscriptions/service.ts`. There is intentionally no public upgrade or
plan-assignment endpoint.

Future Stripe integration will need a payment customer/subscription identity,
webhook signature verification, an administrator-controlled mapping from Stripe
price IDs to plan codes, and idempotent webhook processing. Payment success
must be the only path that assigns PRO or BUSINESS.
