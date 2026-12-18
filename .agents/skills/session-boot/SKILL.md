---
name: session-boot
description: >-
  Use at the start of every coding session in Muejam Studio to recover institutional
  context cleanly, inspect git state, and pick one unblocked atomic P0 task from
  .agents/state/features.json without duplicating work across parallel developers.
---

# Muejam Session Boot

Run this concise shift-change boot sequence before reading broad codebase files or writing code.

## Steps

1. **Read Durable Context (Strictly Bounded):**
   - Read `MEMORY.md` (curated facts & gotchas).
   - Read the last 2 entries of `docs/PROGRESS.md`.
2. **Inspect Live Repo & Task Board:**
   - Run `git status` and `git branch --show-current`.
   - Run `bun run tasks --ready` (or `bun run tasks --ready --track <core-rust|media-gpu|app-edge>` for your assigned developer track).
3. **Select Exactly One Atomic Task:**
   - Pick **one** `FAIL` task whose `depends_on` list is 100% `PASS`.
   - Read ONLY the relevant `SRS.md` requirement lines matching its `req_ids` and the directory `AGENTS.md` covering its `owned_paths`.
4. **Isolate Work:**
   - Use the installed `superpowers:using-git-worktrees` skill to work on a clean branch/worktree (`feat/t-XXX-short-slug`) before writing any failing test.

## Verification
- Confirm you can state: (a) the exact Task ID `T-XXX`, (b) its `owned_paths`, (c) its `req_ids`, and (d) the exact failing test you will write first (`RED`).
