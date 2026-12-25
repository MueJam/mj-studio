# Muejam Studio — Documentation Hub (`docs/`)

Organized single-source index for engineers, AI agents, designers, and investors.

## 1. Reading Order by Role

| Role | Start Here (Exact Order) |
| :--- | :--- |
| **New Human Developer (Dev A/B/C)** | [Guidebook](GUIDEBOOK.md) → [Roadmap](ROADMAP.md) → [TASKS.md](../TASKS.md) → [Architecture](ARCHITECTURE.md) → [Naming Rules](NAMING_RULES.md) |
| **UI / Graphics Engineer (`apps/web/src/components/ui`, `crates/muejam-text`)** | [Visual & OKLCH Style Guide](STYLE_GUIDE.md) → [Naming Rules](NAMING_RULES.md) → [SRS §4.2](specs/SRS.md#42-timeline-core--media-engine-req-tim-req-med) |
| **AI Coding Agent (Shift-Change Boot)** | [Root AGENTS.md](../AGENTS.md) → [MEMORY.md](../MEMORY.md) → [Progress Log](PROGRESS.md) → `bun run tasks --ready` |
| **Founders / Investors / GTM** | [Commercial Brief & Unit Economics](specs/GTM_AND_ECONOMICS.md) ([Interactive HTML](specs/GTM_AND_ECONOMICS.html)) → [Roadmap](ROADMAP.md) |

---

## 2. Complete Document Directory

| Category | Document | Authority / Purpose |
| :--- | :--- | :--- |
| **Specifications (`docs/specs/`)** | [SRS.md](specs/SRS.md) ([HTML](specs/SRS.html)) | Frozen `MJS-SRS-001 v1.2.2` normative requirements (`shall`), equations `Eq. 1–7`, repo layout & CI gates |
| **Commercial (`docs/specs/`)** | [GTM_AND_ECONOMICS.md](specs/GTM_AND_ECONOMICS.md) ([HTML](specs/GTM_AND_ECONOMICS.html)) | Frozen `MJS-GTM-001 v1.0.1` positioning, pricing, COGS/LTV/P&L model & 30-day pre-sell plan |
| **Execution & Plans** | [ROADMAP.md](ROADMAP.md) | End-to-end delivery timeline (Pre-Code → `P0` Wks 1–12 → `P1` Wks 13–20 → `P2` Wks 21+) & exit gates |
| **Backlog (Auto-Synced)** | [TASKS.md](../TASKS.md) | Per-developer (`core-rust`, `media-gpu`, `app-edge`) checklist auto-generated from `.agents/state/features.json` |
| **Engineering Manuals** | [GUIDEBOOK.md](GUIDEBOOK.md) | Day-to-day developer & agent handbook (setup, worktrees, TDD, debugging, token & swarm optimization) |
| **Standards & Craft** | [ARCHITECTURE.md](ARCHITECTURE.md) | 7-Context topology, DOD vs. SOLID/OOP boundaries, Calibrated NASA Power of 10 & Day-1 tips |
| **Visual & Naming** | [STYLE_GUIDE.md](STYLE_GUIDE.md) | OKLCH darkroom/light palette, tabular SMPTE typography, caption safe zones & 60fps Canvas UX |
| **Identifiers** | [NAMING_RULES.md](NAMING_RULES.md) | Strict naming conventions for files, TS, Rust, WebGPU/WGSL, SQL, APIs, env vars & Git branches |
| **Decisions (ADRs)** | [adr/README.md](adr/README.md) | Canonical split records [ADR-0001](adr/0001-flicks-timebase-and-int53-wire.md) – [ADR-0008](adr/0008-dual-html-coop-direct-r2-and-allowlist-egress.md) + MADR template for `0009+` |
| **Operations & Tooling** | [MCP_SETUP.md](MCP_SETUP.md) | Maximum MCP Stack (`serena`, `context7`, `playwright`, `cloudflare`, `sentry`, `github`) |
| **Shift Handoffs** | [PROGRESS.md](PROGRESS.md) | Append-only session log (paired with `< 200`-line [MEMORY.md](../MEMORY.md)) |
