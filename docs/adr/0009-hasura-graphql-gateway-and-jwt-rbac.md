# ADR-0009: Hasura GraphQL Gateway, JWT Claims & Default-Deny Proxy

- **Status:** Accepted
- **Date:** 2026-12-24
- **SRS Traceability:** `REQ-SEC-01`, `REQ-SEC-02`, `REQ-DATA-01` (Supersedes REST-only portions of `ADR-0005` / `ADR-0008`)

## Context
Muejam Studio is reusing the existing hosted Hasura GraphQL Engine (`https://graphql.muejam.com/v1/graphql`). Audit of the legacy proxy (`C:\FM\studio\src\app\api\graphql\route.ts`) revealed unauthenticated anonymous forwarding, no query depth/complexity cap, and no operation allowlist.

## Decision
1. All browser GraphQL traffic routes through `POST /api/graphql` on `apps/edge-api` (default-deny).
2. Unauthenticated callers are permitted **only** for explicitly allowlisted public read operations (`recipes` published gallery/detail).
3. Authenticated callers verify the `httpOnly` session cookie and receive a short-lived (`<= 15 min`) HS256 Hasura-scoped JWT carrying `https://hasura.io/jwt/claims` (`x-hasura-user-id`, `x-hasura-default-role: "user"`, `x-hasura-allowed-roles: ["user"]`).
4. `HASURA_ADMIN_SECRET` is **never** exposed to browsers or forwarded by `/api/graphql`.
5. Enforce `<= 256 KiB` body cap and iterative query depth `<= 6` (blocking fragment-bomb / introspection abuse).
6. Hasura row-level permissions enforce `owner_id = { _eq: "X-Hasura-User-Id" }` across all private tables.

## Alternatives Rejected
- **Direct browser-to-Hasura with long-lived token:** Exposes endpoint to CORS/ad-blocker drops and weakens cookie revocation/CSRF controls.
- **Unrestricted proxy passthrough:** Mirrors legacy `C:\FM\studio` security gap allowing unauthenticated GraphQL queries and DoS nesting.

## Consequences & Verification
- **Benefit:** Unified typed GraphQL surface reusing existing Hasura infrastructure with strict tenant isolation.
- **Tradeoff / Mitigation:** Proxy adds ~1 hop; keep typed client (`@muejam/graphql`) minimal (`fetch` + Zod, zero Apollo bloat).
- **Verification Gate:** `apps/edge-api/tests/routes/graphql.test.ts` (401 on private anon queries, 400 on depth > 6, 200 on allowlisted public `recipes`, JWT claim assertion, zero admin-secret header).
