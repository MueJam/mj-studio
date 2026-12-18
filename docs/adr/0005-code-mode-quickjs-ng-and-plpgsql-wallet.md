# ADR-0005: Cloudflare Code Mode + `ts-blank-space` + `@jitl/quickjs-ng` + `PL/pgSQL` Wallet

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-INT-02`, `REQ-AGT-01..04`, `REQ-PUB-03`, `REQ-PERF-06`, `REQ-SEC-05`, `REQ-SEC-07`, `T-020..T-022`, `T-025`

## Context
Exposing 50+ granular NLE JSON-schema MCP tools bloats context (`150k–1.17M` tokens), triggers multi-turn latency, and mirrors OpenCut's planned 4-API fragmentation. Locally executing AI-authored TypeScript requires stripping types cleanly without `esbuild-wasm`'s ~10 MB binary, isolating Bellard QuickJS CVEs, blocking prompt-injected footage from triggering paid API calls inside `execute()`, and enforcing atomic billing locks over Neon's stateless HTTP driver (which rejects multi-round-trip interactive SQL transactions and `PL/pgSQL` `SERIALIZABLE` blocks).

## Decision
1. Expose **one unified `@muejam/sdk`** (`erasableSyntaxOnly: true`) via **Cloudflare Code Mode** (`discover()` + `execute()` + 3 direct single-turn read helpers, `<= 1,000` fixed prompt tokens).
2. Strip erasable TypeScript with **`ts-blank-space` (~5 KB gz)** preserving exact line/column numbers, and run inside **`@jitl/quickjs-ng-wasmfile-*`** (patched past `CVE-2026-1145`, `<= 32 MiB`, `500 ms` fuel, local WAL-synced kernel slice) or CF Dynamic Workers V8 Isolates.
3. Make `execute()` **100% pure** (`tx.generate()` emits declarative `GenerateIntent` nodes only).
4. Execute credit holds and webhook settlements inside single-statement PostgreSQL **`PL/pgSQL` functions (`READ COMMITTED` + `SELECT ... FOR UPDATE`)** invoked over Neon HTTP, backed by `user_wallets(available >= 0, reserved >= 0)` and `UNIQUE(provider, provider_tx_id)`.

## Alternatives Rejected
- **Raw multi-tool JSON-schema MCP / `esbuild-wasm`:** Massive prompt overhead + 10 MB WASM bloat.
- **Multi-fetch HTTP SQL transactions:** Fails atomicity on stateless Cloudflare Workers + Neon HTTP.

## Consequences & Verification
- **Tradeoff / Mitigation:** `ts-blank-space` forbids non-erasable TS syntax (`enum`, parameter properties) → enforced at compile time via `"erasableSyntaxOnly": true` on `packages/sdk/tsconfig.json`.
- **Verification Gate (`T-020..T-025`):** Token budget gate (`<= 1k`), sandbox fuzz + prompt-injection spend test (`0` API calls from adversarial audio), and 50-webhook / 20-job concurrency Postgres race tests.
