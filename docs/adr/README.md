# Architectural Decision Records (ADRs)

Canonical MADR records extracted from [docs/specs/SRS.md](../specs/SRS.md) (`MJS-SRS-001 v1.2.2`). Every implementation decision that extends or creates an exception beyond these baselines requires a new numbered record (`0009-*.md`) before code merges.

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
| [ADR-0008](0008-dual-html-coop-direct-r2-and-allowlist-egress.md) | Dual-HTML Hard-Nav COOP/COEP + Direct R2 (`CORP`) + Allowlist Egress | Accepted | `REQ-SEC-01/03/04`, `REQ-DATA-03` |

---

## MADR Template (`0009-short-title.md+`)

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
