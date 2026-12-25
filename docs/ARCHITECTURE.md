# Muejam Studio — Architecture, Standards & Day-1 Recommendations

Operational engineering handbook complementing [docs/specs/SRS.md](specs/SRS.md) (`MJS-SRS-001 v1.2.2`), [docs/STYLE_GUIDE.md](STYLE_GUIDE.md), and canonical records in [docs/adr/](adr/README.md).

---

## 1. System Topology: 7-Context Isolation & Pure Code Mode

Muejam Studio decouples UI responsiveness, real-time audio hardware timing, hardware video decode, persistent OPFS locks, GPU ASR inference, and untrusted AI/user scripts across **7 isolated browser contexts**:

```mermaid
flowchart LR
  subgraph UI["1. Main Thread (0 React Re-renders/s)"]
    REACT["Thin React 19 UI + Canvas Timeline"]
    AC["AudioContext Routing"]
  end

  subgraph AUDIO["2. OS Real-Time Audio Thread"]
    AW["AudioWorkletProcessor\n(Zero-Alloc Stereo SAB + Atomic PTS)"]
  end

  subgraph KW["3. Kernel Worker (Rust/WASM <=250KB)"]
    STORE["Snapshots O(1) · Dirty-Track Index · Eq.3 Ripple · Stage 1 Gate"]
  end

  subgraph MW["4. Media Worker (WebGPU + WebCodecs)"]
    MED["Mediabunny · submit()->close() · AudioData.close()\nEq.4 Chunk Ducking · Lazy muejam-text (<=500KB)"]
  end

  subgraph SW["5. Sandbox Worker (@jitl/quickjs-ng)"]
    SBX["ts-blank-space (~5KB) · WAL Kernel Slice\nPure execute() -> GenerateIntent Only"]
  end

  subgraph OP["6. Storage Worker"]
    OPFS["Persistent OPFS SyncAccessHandle Locks · 409 clip_id Rebase"]
  end

  subgraph AI["7. Isolated ASR Worker"]
    ASR["Parakeet TDT 0.6B WebGPU · <=2s device.destroy() Teardown"]
  end

  REACT -->|"Atomic Tx"| STORE
  SBX -->|"DeltaBundle"| STORE
  STORE -->|"FramePlan"| MED
  STORE <-->|"WAL"| OPFS
  STORE <-->|"WAL Sync"| SBX
  MED -->|"Pre-Ducked Stereo SAB"| AW
  AW -->|"Atomic Audio PTS"| MED
  AW -->|"Atomic Playhead"| REACT
  OPFS -->|"Chunks"| ASR
  ASR -->|"Word Flicks"| STORE
```

---

## 2. Hybrid Architecture: DOD Hot Core vs. SOLID/OOP Periphery

| Zone | Packages / Crates | Paradigm | Structural Rules |
| :--- | :--- | :--- | :--- |
| **Tier 1: Hot Core** | `crates/muejam-kernel`, `crates/muejam-text`, `packages/media-engine` (frame/audio loops) | **Data-Oriented Design (DOD)** | Structure of Arrays (SoA), contiguous prefix-max interval slices, pre-allocated SAB rings & uniform/staging buffers, index handles instead of pointer graphs, zero JSON crossing on hot frames. |
| **Tier 2: Periphery** | `packages/sdk`, `packages/sandbox`, `packages/storage`, `packages/ai`, `packages/db`, `apps/web` (`src/components/ui`), `apps/edge-api` | **SOLID / OOP Modularity** | Single Responsibility slices (`<= 400` LOC), Dependency Inversion (`ILLMProvider`, `ITTSProvider`, `IGenMediaProvider`, `IBlobStore`), Interface Segregation, Command/Transaction pattern (`DeltaBundle` + `GenerateIntent`), Zod runtime trust boundaries. |

### Acyclic Dependency Boundaries (Biome CI-Enforced)
- `packages/*` and `crates/*` **never** import from `apps/*`.
- `apps/web` **never** imports `@muejam/db` or server secrets.
- `packages/storage` **never** imports `packages/media-engine` (Media Engine writes proxies and peaks through `packages/storage`'s `IBlobStore` interface).
- `packages/ai` splits cleanly by track: `packages/ai/src/asr/**` (Track B) vs. `packages/ai/src/providers/**` (Track C).

---

## 3. Calibrated NASA JPL Power of 10 Rules

Adapted practically for Rust 2024 + TypeScript 5.9 + React 19 (zero compliance theater):

| # | JPL Principle | Tier 1: Rust DOD & Media Hot Paths | Tier 2: TS SOLID/OOP Periphery | Enforcement |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Simple Control Flow** | `#![forbid(unsafe_code)]` in `muejam-kernel` (future SIMD requires an isolated documented module + ADR). Zero direct/indirect recursion; linear `match`/iterators. | Zero unbounded recursion; flat early returns; cognitive complexity `<= 10`. | Rustc + Biome `noExcessiveCognitiveComplexity` |
| **2** | **Fixed Loop Bounds** | Enforce `MAX_CLIPS`/`MAX_TRACKS` at **mutation & ingest boundaries** (slices are then naturally bounded without noisy `.take(N)`). Every `while`/`loop`/convergence solver requires an explicit iteration cap. | Explicit upper bounds on every API pagination loop, retry loop, and `while` loop. | Unit tests + Power-of-10 audit |
| **3** | **Bounded Hot-Path Allocation** | True zero-alloc inside `AudioWorkletProcessor.process()` and Rust `FramePlan` queries. In Media Worker JS, reuse staging/uniform `TypedArray`s, buffers, and textures. | Normal React/JS heap allocation allowed in UI & control plane; zero per-frame object churn inside `rAF`/canvas playhead ticks. | Criterion + heap drift E2E (`<= 15 MiB`) |
| **4** | **Short Functions & Split Modules** | Hard cap `<= 60` executable lines per Rust function (`clippy.toml`); split cohesive submodules (`<= 400` LOC soft cap, `450` block) instead of trimming invariants. | `<= 60` lines for logic functions & hooks; `<= 150` lines for declarative React JSX layout components; `<= 400` LOC soft cap (`450` hard block — extract cohesive helper/adapter modules or split test files when preserving important logic). | `clippy.toml` + `scripts/git-guard.mjs` |
| **5** | **Types-First Invariants** | Encode invariants in types first (`Flicks`, `NonZeroU32`, discriminated enums). Add `debug_assert!` strictly for numeric, range, or ordering invariants the compiler cannot prove (never `debug_assert!(true)`). | Zod schema validation at every external trust boundary (HTTP, OPFS, Worker messages, QuickJS output) + explicit domain `invariant()` guards. | `proptest` (100k sequences) + Zod |
| **6** | **Minimal Data Scope** | Immutable `let` by default; narrowest block scope; zero mutable globals. | `const` by default; zero `var`; zero module-scope mutable pools or TCP DB pools. | Clippy + Biome `noVar`/`useConst` |
| **7** | **Check All Returns & Inputs** | `#[must_use]` on domain returns; `#![cfg_attr(not(test), deny(clippy::panic))]` + `unwrap_used`/`expect_used = "deny"` (allowed in tests via `clippy.toml`). | Explicit `Result` or `try/finally` handle disposal (`VideoFrame.close()`, `AudioData.close()`); zero swallowed errors or silent dummy packets. | Clippy + `tsc --strict` |
| **8** | **Limit Metaprogramming** | Avoid complex `proc_macro` or opaque `macro_rules!`; prefer explicit traits/generics. | Zero `eval`/`new Function`/prototype patching; `erasableSyntaxOnly: true` in `packages/sdk` enforcing `ts-blank-space` compatibility. | `tsc` + CSP + Biome |
| **9** | **Restrict Indirection** | Flat index handles into `Vec` arenas instead of `Rc<RefCell<...>>` pointer graphs; single-level borrowing. | `strictNullChecks`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`; flat normalized state stores. | `tsconfig.base.json` + review |
| **10** | **Zero Warnings** | `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`. | `biome check` + `tsc --noEmit` + `vitest run` with zero warnings tolerated in CI. | `.githooks/` + `.github/workflows/ci.yml` |

---

## 4. 3-Developer Parallel Ownership & Rebalancing

| Track | Developer Role | Owned Paths (Strict Non-Overlap) | Task Range |
| :--- | :--- | :--- | :--- |
| **`core-rust`** | Dev A — Kernel & Local Store | `crates/muejam-kernel/**`, `crates/muejam-text/**`, `packages/storage/**` | `T-001..T-010` |
| **`media-gpu`** | Dev B — Media Worker, WebGPU & Local ASR | `packages/media-engine/**`, `packages/ai/src/asr/**` | `T-011..T-019` |
| **`app-edge`** | Dev C — SDK, Sandbox, Edge API, DB & UI | `packages/{sdk,sandbox,db,ui,config}/**`, `packages/ai/src/providers/**`, `apps/**` | `T-020..T-032` |

**Rebalancing Rule:** Once Dev A finishes `T-010` and Dev B finishes `T-019`, they roll directly onto `T-031` and `T-032` so all three developers hit the `P0` MVP launch together.

---

## 5. High-Leverage Day-1 Recommendations (Zero Over-Engineering)

Five small practices that pay huge compounding dividends for a 3-developer AI-assisted team:

1. **Dev/Test `FrameHandleRegistry` Wrapper (`T-013`, `T-015`):** Wrap `VideoFrame` and `AudioData` acquisition in a tiny dev/test handle tracker recording allocation callsites and failing loudly on unclosed handles at turn/chunk end (compiled out to zero cost in production). Prevents hardware DPB stalls on Day 1 instead of debugging browser tab freezes in Week 10.
2. **Programmatic Micro-Media Fixtures (`T-012`..`T-018`):** Never commit `.mp4` or `.wav` binaries (`> 500 KiB` blocked). Generate 1-second synthetic VFR MP4s, `BT.2100` HLG test frames, and high-crest WAV tones dynamically in test setup.
3. **Dual-Purpose "Silence Remover + Rough-Cut" Slice (`T-008` + `T-015` + `T-031`):** Shipping the local silence-removal workflow cleanly first gives you *both* your end-to-end integration testbench *and* the zero-login micro-tool for Week 2 commercial validation (`MJS-GTM-001 §7`).
4. **Thin Feature Kill-Switches in `@muejam/config`:** Gate non-critical GPU toggles (`ENABLE_HDR_TONEMAP`, `ENABLE_LOCAL_ASR`, `ENABLE_AGENT_GENERATION`) behind clean runtime config flags so an unexpected OS GPU driver regression can be mitigated in minutes without a full rollback.
5. **Strict Fresh-Context Verification Gate:** Never flip a contract in `.agents/state/features.json` from `FAIL` to `PASS` inside the same agent session that wrote the implementation—always invoke `.agents/skills/fresh-context-verifier/SKILL.md`.
