---
name: session-handoff
description: >-
  Use at the end of any Muejam Studio work session or before opening a pull request
  to verify all automated gates, update docs/PROGRESS.md, prune MEMORY.md under 200
  lines, and leave a clean, shift-change-ready git state.
---

# Muejam Session Handoff

Execute before closing a session or handing off a branch to another developer or agent.

## Steps

1. **Run Full Zero-Warning Verification Gates:**
   - Run `bun run check` (`biome check` + `tsc --noEmit`).
   - Run `bun run test` (`vitest run --passWithNoTests`).
   - Run `bun run rust:check` (`cargo fmt --check` + `cargo clippy --workspace --all-targets -- -D warnings`) and `bun run rust:test`.
   - Run `node scripts/git-guard.mjs --self-test` and `bun run tasks --validate`.
2. **Contract Status Check:**
   - Only mark a task `PASS` in `.agents/state/features.json` if `fresh-context-verifier` has signed off with exact passing command output and commit SHA. Otherwise leave it `FAIL` and note remaining sub-items.
3. **Update Shift-Change Memory:**
   - Append a `<= 8`-line session summary to `docs/PROGRESS.md` (Date, Task ID, what changed, exact commands verified, blockers, exact next step).
   - If you uncovered a durable architectural gotcha, add 1–2 bullets to `MEMORY.md` and prune stale bullets so `MEMORY.md` stays strictly `< 200` lines.
   - Update `CHANGELOG.md` `[Unreleased]` concisely with user-visible, architectural, or completed contract changes.
4. **Clean Commit Hygiene:**
   - Verify `git status` has zero stray temp files or `> 500 KiB` binaries.
   - Commit with a Conventional Commit message (`feat(kernel): ...`, `test(media): ...`); never pass `--no-verify` or `-n`.

## Verification
- Confirm `git status` is clean, all checks exited `0`, and `docs/PROGRESS.md` contains today's handoff entry.
