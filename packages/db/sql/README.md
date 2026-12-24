# Muejam Studio — Postgres `PL/pgSQL` Ledger Functions (`T-025`)

Apply SQL files in strict order:

1. `packages/db/drizzle/0000_init.sql` (schema tables, enums, indexes, constraints)
2. `packages/db/sql/0001_ledger_functions.sql` (`reserve_credits`, `settle_or_release_credits`, `settle_billing_webhook`, `release_expired_reservations`)

All functions run under default `READ COMMITTED` with `SELECT ... FOR UPDATE` row locks ordered strictly as `user_wallets -> credit_ledger / subscriptions / ai_jobs`, safe for single-statement execution over the standard PostgreSQL connection that also backs Hasura.
