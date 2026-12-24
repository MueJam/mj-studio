# Hasura Metadata (Hosted Instance — `https://graphql.muejam.com/v1/graphql`)

Hasura is the GraphQL data API in front of the Muejam PostgreSQL database. PostgreSQL remains the
database of record (used directly by Better Auth, the PL/pgSQL credit ledger and migrations);
Hasura enforces per-user row permissions and allowlisted operations for browser/app data reads.
Both Hasura and the edge API point at the same standard PostgreSQL connection (`DATABASE_URL`).

Apply metadata against your Hasura instance using Hasura CLI:

```powershell
# Set HASURA_GRAPHQL_ENDPOINT and HASURA_GRAPHQL_ADMIN_SECRET in your shell (never commit!)
hasura metadata apply --endpoint "$env:HASURA_GRAPHQL_ENDPOINT" --admin-secret "$env:HASURA_GRAPHQL_ADMIN_SECRET"
```

## Required Environment Variables (Edge API)
- `DATABASE_URL` — PostgreSQL connection string for the Hasura backing database
- `HASURA_GRAPHQL_URL` — `https://graphql.muejam.com/v1/graphql`
- `HASURA_JWT_SECRET` — Shared HS256 signing secret matching Hasura `HASURA_GRAPHQL_JWT_SECRET` (`>= 32` chars)
- **Never** expose `HASURA_ADMIN_SECRET` to browsers or generic `/api/graphql` proxy routes (`ADR-0009`).

## Row-Level Security Rules (`tables.yaml`)
- `projects`, `project_assets`, `brand_kits`, `ai_jobs`, `user_wallets`, `credit_ledger`: `owner_id` / `user_id` filtered strictly by `X-Hasura-User-Id`.
- `recipes`: anonymous role `public` allows `select` strictly where `is_public = true` and only public columns (`id`, `slug`, `title`, `description`, `preset_json`, `created_at`).
- Billing mutations (`settle_billing_webhook`, `reserve_credits`, `settle_or_release_credits`) run strictly inside single-statement `PL/pgSQL` (`ADR-0011`) — **never** exposed directly as GraphQL mutations to end users.

## Auth Bridge
- `/api/graphql` accepts **Better Auth** sessions via the configured Better Auth bridge and mints a
  short-lived HS256 Hasura JWT (`x-hasura-user-id`, `x-hasura-default-role: user`) — no admin secret
  ever leaves the server. Allowlisted operations live in `packages/graphql/src/operations.ts` and
  `metadata/query_collections.yaml`.
