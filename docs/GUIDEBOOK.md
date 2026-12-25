# Muejam Studio — Developer & AI Agent Operational Guidebook

Practical runbook for the **2–3 parallel developers** and **autonomous AI agents** building Muejam Studio. Read this once at onboarding; keep [AGENTS.md](../AGENTS.md) as your daily quick-reference.

---

## 1. Day-0 Local Setup (Windows / macOS / Linux)

1. **Verify Tooling:** `bun -v` (`1.3.3`), `node -v` (`24.x`), `rustc -V` (`>= 1.88`), `wasm-pack -V`, `git -v`.
2. **Install & Auto-Activate Git Hooks:**
   ```bash
   bun install              # Installs devDeps and sets git core.hooksPath -> .githooks
   bun run check            # Biome + TypeScript across all 10 workspaces (must exit 0)
   bun run rust:check       # cargo fmt --check + clippy --workspace --all-targets -D warnings
   bun run tasks --ready    # Lists unblocked P0 tasks per developer track
   ```
3. **Never Bypass Safety Gates:** `.githooks/pre-commit` enforces binary size (`<= 500 KiB`), secret scanning, source LOC caps (`400` warn / `450` block), ADR/JSON integrity, and staged Clippy/Biome checks. Never pass `--no-verify` / `-n` (blocked by Antigravity `PreToolUse` hook).

---

## 2. Daily Parallel Workflow (3 Developers, Zero Conflicts)

1. **Claim One Task on Your Track:**
   - Dev A: `bun run tasks --ready --track core-rust`
   - Dev B: `bun run tasks --ready --track media-gpu`
   - Dev C: `bun run tasks --ready --track app-edge`
2. **Create an Isolated Worktree:**
   ```bash
   git worktree add ../muejam-t-001 -b feat/t-001-flicks-math main
   ```
   Stay **strictly inside the task's `owned_paths`** (listed in `.agents/state/features.json`). If a task requires touching another developer's package interface (`IBlobStore`, `@muejam/sdk`), coordinate the type contract PR first.
3. **Execute Strict Red → Green → Refactor (TDD):**
   - Write a failing test inside the module's dedicated `tests/` directory first (`packages/<pkg>/tests/<module>/*.test.ts`, `apps/<app>/tests/**`, or `crates/<crate>/tests/*.rs`; never place `*.test.*` inside `src/`) (`RED`).
   - Implement the minimal compliant DOD/SOLID code (`GREEN`).
   - Audit against [ARCHITECTURE.md §3](ARCHITECTURE.md) (Power of 10), [NAMING_RULES.md](NAMING_RULES.md), and [STYLE_GUIDE.md](STYLE_GUIDE.md) (`REFACTOR`).
4. **Fresh-Context Verifier & Sync:**
   - Run `fresh-context-verifier` (isolated read-only subagent) before flipping `.agents/state/features.json` from `"FAIL"` to `"PASS"`.
   - Run `bun run tasks:sync` to regenerate `TASKS.md` from `.agents/state/features.json` (zero manual `TASKS.md` edits — CI rejects unsynced diffs).
   - Update `CHANGELOG.md` `[Unreleased]` concisely, append a `<= 8`-line summary to [docs/PROGRESS.md](PROGRESS.md), prune `MEMORY.md` (`< 200` lines), and open your PR using [.github/PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md).

---

## 3. Token Optimization Rules (Cut LLM Spend & Prevent Context Rot)

Every wasted file read degrades reasoning accuracy and burns tokens. Follow these hard rules in every agent session:

1. **Locate Before Reading:** Always search with `rg -n "<symbol>"` before opening a file. Never read whole files > 200 lines; read strictly the target slice (`StartLine`..`EndLine`, `<= 150` lines).
2. **Never Ingest Bloat Directories:** Never read or grep inside `node_modules/`, `target/`, `dist/`, `.git/`, `bun.lock`, or `docs/specs/*.html` during coding tasks.
3. **Read Only Your Task's `REQ-*` Lines:** Query `rg -n "REQ-TIM-04" docs/specs/SRS.md` instead of re-reading the entire 450-line SRS every turn.
4. **Use Filtered Task Queries:** Run `bun run tasks --ready --track <yours>` instead of loading all 32 tasks in `.agents/state/features.json` repeatedly.
5. **Delegate Broad Scans:** Use a read-only `research` subagent whenever an investigation spans `> 5` files so verbose search output never pollutes your main coding context.
6. **Runtime Agent Code Mode:** Inside `@muejam/sdk`, agents use `discover()` + `execute()` (`<= 1,000` fixed prompt tokens) + 3 direct read helpers — never expose raw multi-tool JSON schemas (`ADR-0005`).
7. **Compact Proactively:** Recommend `/compact` when switching between subtasks or after large debugging traces.

---

## 4. Multi-Agent & Parallel Swarm Rules

Applies when delegating work to subagents (`invoke_subagent`) or when the user explicitly activates `/swarm`:

1. **Never Start a Swarm Unprompted:** Only use the `swarm` tool when the user explicitly invokes `/swarm` or a loaded skill mandates it. For normal delegation, use targeted `invoke_subagent` calls.
2. **Strict File Ownership Lock (No Concurrent Writes to Same File):** Every parallel worker or subagent receives an explicit disjoint `owned_paths` glob matching `.agents/state/features.json`. Two agents **never** edit the same file simultaneously.
3. **Isolate Writing Workspaces:** Parallel authors use separate Git worktrees (`superpowers:using-git-worktrees`) or `Workspace: "share"` / `"branch"`; read-only reviewers and `fresh-context-verifier` keep default read-only inheritance.
4. **Coordinator Owns Shared State & `PASS` Flips:** Individual implementation workers never directly modify `MEMORY.md`, `docs/PROGRESS.md`, `TASKS.md`, or flip `features.json` to `PASS`. The coordinator integrates clean diffs, invokes `fresh-context-verifier`, runs `bun run check && bun run test && bun run rust:check && bun run rust:test`, and runs `bun run tasks:sync`.
5. **Cap Parallel Fan-Out:** Limit active writing workers to at most 3 (one per developer track `core-rust`, `media-gpu`, `app-edge`) to avoid integration thrash.

---

## 5. Debugging Playbook (Project-Specific Quick Hits)

- **`VideoDecoder` stalls after ~10 frames:** A `VideoFrame` wasn't closed or `frame.close()` ran before `device.queue.submit()`. Audit `try/finally` disposal (`ADR-0004`).
- **`SharedArrayBuffer is not defined` on `/studio`:** Check `self.crossOriginIsolated === true`, verify the Next `/studio` document sent `COOP: same-origin` + `COEP: require-corp` + `CORP: same-origin` + `Cache-Control: private, no-cache`, and confirm boundary navigation uses a plain document link / `window.location.assign()` across the `(studio)` root layout (`ADR-0013`).
- **Clippy fails on `assert!`/`unwrap()` inside unit tests:** Confirm `clippy.toml` still sets `allow-unwrap-in-tests = true` / `allow-expect-in-tests = true` and `lib.rs` uses `#![cfg_attr(not(test), deny(clippy::panic))]`.
- **`git commit` fails on `TASKS.md` drift:** Run `bun run tasks:sync` after modifying `.agents/state/features.json` and stage `TASKS.md` alongside it.
