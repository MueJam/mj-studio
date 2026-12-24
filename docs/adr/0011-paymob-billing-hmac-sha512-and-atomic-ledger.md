# ADR-0011: Paymob Billing (HMAC-SHA512) & Atomic `PL/pgSQL` Ledger

- **Status:** Accepted
- **Date:** 2026-12-24
- **SRS Traceability:** `REQ-SEC-06`, `REQ-SEC-07`, `REQ-PUB-03` (Supersedes Stripe in `ADR-0005` / `ADR-0008`)

## Context
Muejam Studio replaces Stripe completely with Paymob (`accept.paymob.com`) supporting EGP card and mobile wallet payments. Audit of legacy `C:\FM\studio\src\app\api\payments\paymob-callback\route.ts` uncovered a non-atomic two-request double-credit race and PAN/HMAC preimage logging.

## Decision
1. Remove Stripe checkout/webhook code completely; allowlist only `accept.paymob.com` for API egress and `form-action 'self' https://accept.paymob.com` in app CSP.
2. Authoritative server-side EGP catalog (`creator`, `pro`, `studio`, `topup_200`); client prices/amounts are ignored.
3. Three-step Paymob checkout (`auth/tokens` → `ecommerce/orders` → `acceptance/payment_keys`) executes strictly through `T-026` allowlisted egress with timeouts.
4. Webhook (`POST /api/payments/paymob-callback`) verifies the exact 20-field **HMAC-SHA512** query signature using pure WebCrypto `crypto.subtle` + `timingSafeEqualBytes`, **with zero PAN, PII, or HMAC preimage logging**.
5. Settlement executes strictly inside single-statement `PL/pgSQL` `settle_billing_webhook('paymob', ...)` (`READ COMMITTED + SELECT ... FOR UPDATE + UNIQUE(provider, provider_tx_id)`), eliminating the concurrent double-credit race permanently.

## Alternatives Rejected
- **Two-step GraphQL check-then-update (`C:\FM\studio`):** Race-prone double-credit vulnerability under concurrent webhook retries.
- **Stripe / dual-provider:** Fully replaced with Paymob per product decision.

## Consequences & Verification
- **Benefit:** Local MENA EGP card & mobile wallet support with mathematically atomic credit conservation.
- **Tradeoff / Mitigation:** USD-only international cards are out of scope unless a future ADR adds a second adapter.
- **Verification Gate:** `apps/edge-api/tests/routes/billing.test.ts` (WebCrypto HMAC-SHA512 golden vector, concurrent duplicate callback single-credit PGlite proof, zero PAN/preimage log spy).
