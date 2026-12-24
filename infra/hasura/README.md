# Hasura Metadata (Existing Hosted Instance — `https://graphql.muejam.com/v1/graphql`)

Apply metadata against your existing Hasura instance using Hasura CLI:

```powershell
# Set HASURA_GRAPHQL_ENDPOINT and HASURA_GRAPHQL_ADMIN_SECRET in your shell (never commit!)
hasura metadata apply --endpoint "$env:HASURA_GRAPHQL_ENDPOINT" --admin-secret "$env:HASURA_GRAPHQL_ADMIN_SECRET"
```

## Required Environment Variables (Edge API)
- `HASURA_GRAPHQL_URL` — `https://graphql.muejam.com/v1/graphql`
- `HASURA_JWT_SECRET` — Shared HS256 signing secret matching Hasura `HASURA_GRAPHQL_JWT_SECRET` (`>= 32` chars)
- **Never** expose `HASURA_ADMIN_SECRET` to browsers or generic `/api/graphql` proxy routes (`ADR-0009`).

## Row-Level Security Rules (`tables.yaml`)
- `projects`, `project_assets`, `brand_kits`, `ai_jobs`, `user_wallets`, `credit_ledger`: `owner_id` / `user_id` filtered strictly by `X-Hasura-User-Id`.
- `recipes`: anonymous role `public` allows `select` strictly where `is_public = true` and only public columns (`id`, `slug`, `title`, `description`, `preset_json`, `created_at`).
- Billing mutations (`settle_billing_webhook`, `reserve_credits`, `settle_or_release_credits`) run strictly inside single-statement `PL/pgSQL` (`ADR-0011`) — **never** exposed directly as GraphQL mutations to end users.
