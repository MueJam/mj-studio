# Architectural Decision Records (ADRs)

Canonical MADR records extracted from [docs/specs/SRS.md](../specs/SRS.md) (`MJS-SRS-001 v1.2.2`). Every implementation decision that extends or creates an exception beyond these baselines requires a new numbered record (`NNNN-*.md`) before code merges.

## Accepted Records

| ADR | Decision | Status | Traceability |
| :--- | :--- | :---: | :--- |
| [ADR-0001](0001-flicks-timebase-and-int53-wire.md) | Universal Flicks Timebase (`705.6 MHz` `i64` / `int53` JS wire) | Accepted | `REQ-TIM-01`, `T-001` |
| [ADR-0002](0002-webcodecs-webgpu-mediabunny-tiny-rust.md) | WebCodecs + WebGPU + Mediabunny + Tiny Rust Kernel | Accepted | `REQ-INT-03`, `REQ-MED-01/08` |
| [ADR-0003](0003-immutable-snapshots-and-dirty-track-index.md) | Immutable Snapshots (`O(1)` Undo) + Dirty-Track Flat Index | Accepted | `REQ-TIM-02/03/04`, `T-003..006` |
| [ADR-0004](0004-main-audiocontext-worker-ducking-and-dpb-disposal.md) | Main `AudioContext` + Media-Worker Ducking + `submit()` → `close()` | Accepted | `REQ-MED-01..07`, `T-013..019` |
| [ADR-0005](0005-code-mode-quickjs-ng-and-plpgsql-wallet.md) | Code Mode + `ts-blank-space` + `@jitl/quickjs-ng` + `PL/pgSQL` Wallet | Accepted | `REQ-AGT-01..04`, `REQ-SEC-05/07` |
| [ADR-0006](0006-lazy-text-wasm-and-preencode-rgba-parity.md) | Separate Lazy `crates/muejam-text` + Pre-Encode RGBA Parity | Accepted | `REQ-MED-05/08`, `T-009` |
| [ADR-0007](0007-two-stage-editorial-verifier.md) | Two-Stage Editorial Verifier (`P0` Hard Gate + `P1` Perceptual) | Accepted | `REQ-AGT-04..06`, `T-008` |
| [ADR-0008](0008-dual-html-coop-direct-r2-and-allowlist-egress.md) | Dual-HTML Hard-Nav COOP/COEP + Direct R2 (`CORP`) + Allowlist Egress | Superseded (storage/billing) by ADR-0010/0011; dual-HTML delivery by ADR-0013 | `REQ-SEC-01/03/04`, `REQ-DATA-03` |
| [ADR-0009](0009-hasura-graphql-gateway-and-jwt-rbac.md) | Hasura GraphQL Gateway, JWT Claims & Default-Deny Proxy | Accepted | `REQ-SEC-01/02`, `REQ-DATA-01` |
| [ADR-0010](0010-wasabi-s3-storage-and-corp-proxy.md) | Wasabi S3 Storage & `CORP: cross-origin` Asset Proxy | Accepted | `REQ-DATA-02/03`, `REQ-SEC-03` |
| [ADR-0011](0011-paymob-billing-hmac-sha512-and-atomic-ledger.md) | Paymob Billing (HMAC-SHA512) & Atomic `PL/pgSQL` Ledger | Accepted | `REQ-SEC-06/07`, `REQ-PUB-03` |
| [ADR-0012](0012-pro-nle-keyframes-effects-and-masks.md) | Pro NLE Keyframes, Multi-Pass WGSL Effects & `JFA+1` Masks | Proposed | `REQ-MED-04/05`, `REQ-TIM-01` |
| [ADR-0013](0013-next-opennext-frontend.md) | Next.js App Router + OpenNext Frontend on the Existing Hono Edge API | Accepted (owner-approved 2026-12-25) | `REQ-INT-01/03`, `REQ-PERF-01`, `REQ-SEC-04`, `T-055..T-073` |

---

## MADR Template (`NNNN-short-title.md+`)

```markdown
# ADR-NNNN: <Short Decision Title>

- **Status:** Proposed | Accepted | Superseded by ADR-XXXX
- **Date:** YYYY-MM-DD
- **SRS Traceability:** REQ-XXX-NN, T-XXX

## Context
<Concrete technical or product constraint encountered during implementation.>

## Decision
<Exact decision made and its boundary.>

## Alternatives Rejected
- **Option A:** <Why rejected with quantitative or platform evidence.>

## Consequences & Verification
- **Benefit:** <What improves.>
- **Tradeoff / Mitigation:** <What gets harder and how we constrain it.>
- **Verification Gate:** <Exact test command or CI gate proving compliance.>
```
