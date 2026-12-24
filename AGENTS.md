# Muejam Studio — Agent Constitution (`AGENTS.md`)

> Single source of truth for every coding agent session. Keep `<= 110` lines; deep manuals live in `docs/GUIDEBOOK.md`, `docs/NAMING_RULES.md`, `docs/STYLE_GUIDE.md`, and `.agents/skills/`.

## 1. Canonical Sources
- **Engineering & Commercial Baselines:** [docs/specs/SRS.md](docs/specs/SRS.md) (`MJS-SRS-001 v1.2.2`), [docs/adr/](docs/adr/README.md) (`ADR-0001..0008`), [docs/specs/GTM_AND_ECONOMICS.md](docs/specs/GTM_AND_ECONOMICS.md).
- **Architecture, Roadmap & Standards:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (Hybrid DOD/SOLID + calibrated NASA Power of 10), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/NAMING_RULES.md](docs/NAMING_RULES.md), [docs/STYLE_GUIDE.md](docs/STYLE_GUIDE.md).
- **Design Hard Rules:** [docs/design/AI_WEB_DESIGN_HARD_RULES.md](docs/design/AI_WEB_DESIGN_HARD_RULES.md) (release-blocking subset) and [AI_WEB_DESIGN_ANTI_PATTERNS.md](docs/design/AI_WEB_DESIGN_ANTI_PATTERNS.md) (full catalog, severity IDs, evidence).
- **Sole Task Ledger:** `.agents/state/features.json` (32 atomic `P0` contracts; run `bun run tasks --ready`; sync [TASKS.md](TASKS.md) via `bun run tasks:sync` — never hand-edit `TASKS.md`).
- **Memory & Handoff:** [MEMORY.md](MEMORY.md) (`< 200` lines) and [docs/PROGRESS.md](docs/PROGRESS.md).

## 2. Mandatory Shift-Change & TDD Loop
1. **Boot (`session-boot`):** Read `MEMORY.md`, tail of `docs/PROGRESS.md`, `git status`, and `bun run tasks --ready --track <yours>`.
2. **Claim One Atomic Task:** Pick 1 unblocked `FAIL` task (`T-xxx`) on an isolated Git worktree (`superpowers:using-git-worktrees`). Stay strictly inside its `owned_paths`.
3. **Test-First (`superpowers:test-driven-development`):** Failing test (**RED**) → minimal DOD/SOLID code (**GREEN**) → Power of 10 & Naming refactor (**REFACTOR**).
4. **Verify (`power-of-10-audit` + `fresh-context-verifier`):** Pass `bun run check`, `bun run test`, `bun run rust:check`, `bun run rust:test`. Never flip `FAIL → PASS` without isolated read-only verifier evidence.
5. **Handoff (`session-handoff`):** Run `bun run tasks:sync`, Conventional Commit (never `--no-verify` / `-n`), append `<= 8` lines to `docs/PROGRESS.md`, prune `MEMORY.md` (`< 200` lines).

## 3. Non-Negotiable Architectural & Naming Invariants
- **Exact Time & Units:** Rust/CBOR stores `i64` Flicks (`705,600,000 Hz`); JS/`@muejam/sdk` uses `int53` (`147.75 d`). Always suffix unit variables (`startFlicks`, `durationMs`, `widthPx`, `offsetNorm`).
- **Exact Space & Anchors (`Eq. 2–3`):** `+x` right, `+y` down, CW `+θ`; `FitMode` binds strictly to master dims (`0 px` proxy drift); speed-exact anchors `t_o = t_k^start + (s_pts - t_k^in) / v_k`.
- **7-Context Isolation & Handles:** Main UI (`0` re-renders/s) + real-time `AudioWorklet` (zero-alloc stereo SAB + atomic clock) + Kernel + Media + Sandbox + dedicated Storage (OPFS locks) + dedicated ASR (`device.destroy() <= 2 s`). Run `queue.submit()` strictly before `frame.close()`, `audioData.close()` after `copyTo()`, and `encodeQueueSize` backpressure.
- **Hasura + PostgreSQL & Atomic Billing:** Hasura GraphQL sits in front of the Muejam PostgreSQL database (the database of record for Better Auth, ledger functions and migrations); `execute()` is pure (`GenerateIntent` only) and wallet/webhook ops run in single-statement `PL/pgSQL` (`READ COMMITTED + FOR UPDATE`) over standard PostgreSQL. Neon serverless is not used.
- **Security (`REQ-SEC-01..08`):** Default-deny auth + RBAC, `httpOnly` rotating cookies, direct R2 `CORP: cross-origin`, magic-byte `PNG`/`WebP` logos, allowlist stock HTTPS egress, dual-HTML hard-nav COOP/COEP + `no-cache`, `<= 256 KiB` JSON cap.
- **Design Hard Rules (`ai-web-design-anti-patterns`):** Every UI/page/component/token/motion/copy/AI-feature change must satisfy [docs/design/AI_WEB_DESIGN_HARD_RULES.md](docs/design/AI_WEB_DESIGN_HARD_RULES.md): semantic HTML, full keyboard/focus, 4.5:1 contrast, 44px targets, no horizontal overflow 320–1440, content visible by default, reduced motion, truthful claims/real product proof (no fake stats/testimonials/logos), flat approved brand palette (no gradient text, glow, glass, default fonts, generic 3-up cards, eyebrow/pill/01-02-03 filler), no client secrets, full AR/EN parity. Run a fresh anti-pattern audit + `web-design-guidelines` + `review-animations` before commit; unresolved Critical/High IDs block merge. Exceptions require written approval in `docs/design/DESIGN.md`; Critical rules are never waived.

## 4. Token Optimization & Swarm Rules
- **Token Economy:** Locate with `rg` before reading; view `<= 150`-line slices; never read `node_modules/`, `target/`, `bun.lock`, or `docs/*.html`; delegate `> 5`-file scans to `research`; use `bun run tasks --ready --track ...`; compact via `/compact` between tasks.
- **Swarm & Parallel Dev (`swarm-parallel-dev`):** Never invoke `swarm` unless `/swarm` is explicitly requested (use `invoke_subagent`). Parallel writers (max 3) must own strictly disjoint `owned_paths` in isolated worktrees/branches; only the coordinator updates shared ledgers (`features.json`, `TASKS.md`, `PROGRESS.md`).
- **Repo Hygiene:** `P0` only until all 32 pass; `<= 400` LOC soft cap (`450` block — when important logic exceeds it, split cohesive helpers/tests into small files, never trim invariants); `0` committed `> 500 KiB` binaries; `apps/web ⊥ packages/db`; `packages/storage ⊥ packages/media-engine`; place all tests in dedicated `tests/` dirs (`packages/*/tests/**`, `apps/*/tests/**`, `crates/*/tests/**`, root `tests/e2e/**` — zero `*.test.*` inside `src/`).

## 5. Progressive Skills Index
- **Installed (`superpowers`):** `test-driven-development`, `using-git-worktrees`, `systematic-debugging`, `verification-before-completion`.
- **Project (`.agents/skills/`):** `session-boot`, `session-handoff`, `power-of-10-audit`, `fresh-context-verifier`, `swarm-parallel-dev`.
- **Design & Motion (`.agents/skills/`):** `ai-web-design-anti-patterns` (hard rules + audit), `web-design-guidelines`, `emil-design-eng`, `animate`, `animation-performance`, `interrupt-ui`, `find-animation-opportunities`, `review-animations`.
