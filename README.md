# Muejam Studio

> *“Time is exact, video is zero-copy, and edits compile to reversible code.”*

Local-first, zero-copy, Code-Mode agent-native web video studio built for 2–3 parallel developers and autonomous AI coding workflows.

## Canonical Baselines

| Document | Version | Purpose |
| :--- | :---: | :--- |
| [Docs Hub & Reading Order](docs/README.md) | `v1.0` | Complete organized index of specs, guides, naming rules, ADRs & runbooks |
| [Developer & Agent Guidebook](docs/GUIDEBOOK.md) | `v1.0` | Day-0 setup, 3-dev parallel flow, TDD, debugging, token optimization & swarm rules |
| [Delivery Roadmap](docs/ROADMAP.md) | `v1.0` | Pre-code validation → `P0` (Wks 1–12 / M4) → `P1` (M6) → `P2` (M8+) milestones |
| [Per-Developer Task Board](TASKS.md) | `Auto-Synced` | Human checklist per track (`core-rust`, `media-gpu`, `app-edge`) synced from `features.json` |
| [Software Requirements Specification](docs/specs/SRS.md) ([HTML](docs/specs/SRS.html)) | `MJS-SRS-001 v1.2.2` | Frozen ISO/IEC/IEEE 29148 engineering spec, math (`Eq. 1–7`), repo layout & CI gates |
| [Commercial Brief & Unit Economics](docs/specs/GTM_AND_ECONOMICS.md) ([HTML](docs/specs/GTM_AND_ECONOMICS.html)) | `MJS-GTM-001 v1.0.1` | Product positioning, rival teardowns, SRS-synced tiers, verified unit economics & pre-sell plan |
| [Architecture & Power-of-10 Handbook](docs/ARCHITECTURE.md) | `v1.0` | 7-context diagram, Hybrid DOD/SOLID, calibrated NASA Power of 10, Day-1 tips |
| [Visual, OKLCH & Interaction Style Guide](docs/STYLE_GUIDE.md) | `v1.0` | Darkroom OKLCH palette, tabular typography, HarfRust/MSDF caption rules & 60fps Canvas UX |
| [Naming Conventions](docs/NAMING_RULES.md) | `v1.0` | Strict identifiers, mandatory unit suffixes, Rust/TS/SQL/API & Git branch conventions |
| [ADR Catalog](docs/adr/README.md) | `ADR-0001..0008+` | Standalone canonical MADR records split from SRS + template for `ADR-0009+` |
| [MCP Stack Setup](docs/MCP_SETUP.md) | `v1.0` | Serena, Context7, Playwright, Cloudflare, Sentry, GitHub & Neon MCP setup |

## Engineering Pillars

1. **Hybrid DOD + SOLID/OOP:** Strict Data-Oriented Design (contiguous arrays, SoA, pre-allocated arenas) inside `crates/*` and `packages/media-engine` hot paths; clean SOLID/OOP boundaries across `packages/sdk`, `packages/ai`, `packages/db`, `apps/edge-api`, and `apps/web`.
2. **Calibrated NASA JPL Power of 10:** `#![forbid(unsafe_code)]`, bounded loops/solvers, `<= 60` LOC logic/Rust functions (`<= 150` LOC declarative JSX, `<= 400` LOC soft file cap), types-first invariants, zero compiler/linter warnings.
3. **Test-First Development (TDD) + Fresh-Context Verification:** Every task in `.agents/state/features.json` starts `FAIL` and flips to `PASS` only after Red → Green → Refactor tests pass and an isolated read-only reviewer verifies evidence.

## Quickstart (Humans & AI Agents)

```bash
# 1. Install minimal workspace dev tooling and auto-activate .githooks/
bun install

# 2. View unblocked atomic tasks per developer track
bun run tasks --ready
bun run tasks --ready --track core-rust   # Dev A: crates/* + packages/storage
bun run tasks --ready --track media-gpu   # Dev B: packages/media-engine + packages/ai/src/asr
bun run tasks --ready --track app-edge    # Dev C: sdk, sandbox, ai/providers, db, ui, apps/*

# 3. Run full zero-warning verification suite
bun run check                             # Biome + TypeScript (all 10 workspaces)
bun run test                              # Vitest (--passWithNoTests)
bun run rust:check                        # cargo fmt --check + clippy --all-targets -D warnings
bun run rust:test                         # cargo test --workspace
```

## 3-Developer Parallel Ownership

| Track | Primary Paths | Tasks | Rebalancing Note |
| :--- | :--- | :---: | :--- |
| **Track A (`core-rust`)** | `crates/*`, `packages/storage/**` | `T-001..T-010` | Rolls onto `T-031`/`T-032` after `T-010` |
| **Track B (`media-gpu`)** | `packages/media-engine/**`, `packages/ai/src/asr/**` | `T-011..T-019` | Rolls onto `T-031`/`T-032` after `T-019` |
| **Track C (`app-edge`)** | `packages/{sdk,sandbox,db,ui}/**`, `packages/ai/src/providers/**`, `apps/*` | `T-020..T-032` | Core UI, Code Mode, Edge API & Billing |
