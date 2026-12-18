---
name: swarm-parallel-dev
description: >-
  Use when running multi-agent parallel development (via invoke_subagent or /swarm)
  or when optimizing token consumption across long sessions on Muejam Studio. Enforces
  disjoint track/owned_paths locks, isolated workspaces, and economical code reading.
---

# Token Optimization & Parallel Swarm Coordination

Follow this procedure when coordinating multiple agents or keeping context lean on large tasks.

## Part A — Token Optimization Protocol

1. **Locate Before Reading:** Run `rg -n "<symbol>"` first; view only `StartLine..EndLine` slices (`<= 150` lines). Never read whole files > 200 lines unless editing the majority.
2. **Hard Exclusion List:** Never read/grep inside `node_modules/`, `target/`, `dist/`, `.git/`, `bun.lock`, or `docs/specs/*.html` during implementation.
3. **Scoped Spec Lookup:** Query `rg -n "REQ-TIM-04" docs/specs/SRS.md` instead of reading all of `SRS.md`. Filter tasks via `bun run tasks --ready --track <track>`.
4. **Delegate Broad Scans:** Spawn `research` (read-only) when surveying `> 5` files so verbose search output stays out of the coding context.
5. **Runtime Agent Code Mode:** Inside `@muejam/sdk`, expose strictly `discover()` + `execute()` (`<= 1,000` tokens) + 3 direct read helpers.

## Part B — Multi-Agent & `/swarm` Coordination Rules

1. **Activation Boundary:** Never call the `swarm` tool unprompted unless the user explicitly invoked `/swarm` or a loaded skill requires it; use `invoke_subagent` for standard delegation.
2. **Disjoint `owned_paths` Lock (Zero Merge Conflicts):** Assign each parallel writer strictly disjoint `owned_paths` from `.agents/state/features.json` (max `3` active writers aligned to `core-rust`, `media-gpu`, `app-edge`). Two agents must **never** edit the same file concurrently.
3. **Workspace Isolation:** Parallel writers operate in separate Git worktrees or `Workspace: "share"` / `"branch"`. Read-only verifiers and reviewers inherit the clean read-only view.
4. **Centralized Shared-Ledger Ownership:** Parallel workers report diffs/tests only; the coordinator alone merges work, invokes `fresh-context-verifier`, updates `.agents/state/features.json` (`FAIL → PASS`), runs `bun run tasks:sync` (`TASKS.md`), and appends `docs/PROGRESS.md`.

## Verification
- After integrating parallel worker outputs, run `bun run check && bun run test && bun run rust:check && bun run rust:test && node scripts/git-guard.mjs --self-test`.
