---
name: fresh-context-verifier
description: >-
  Use before flipping any task in .agents/state/features.json from FAIL to PASS.
  Spawns an isolated read-only subagent with zero prior implementation history to
  adversarially verify acceptance criteria, TDD evidence, and Power of 10 compliance.
---

# Fresh-Context Adversarial Verifier Gate

Prevents "early victory" and confirmation bias by separating implementation from final verification.

## Protocol

1. **Gather Verification Inputs (Do Not Edit `features.json` Yet):**
   - Identify the exact Task ID (`T-XXX`) from `.agents/state/features.json`.
   - Record the exact `git diff main...HEAD` file list and full terminal outputs of the task's `verify_cmd`, `bun run check`, and `bun run rust:check`.
2. **Spawn an Isolated Read-Only Evaluator:**
   - Call `invoke_subagent` with `TypeName: "research"` and `Role: "Fresh-Context Verifier"`.
   - Pass ONLY: (a) the task entry from `.agents/state/features.json`, (b) the referenced `docs/SRS.md` requirement IDs, (c) the list of changed files, and (d) the verification commands to inspect/confirm. Do NOT bias the subagent with persuasion or excuses.
   - Instruct the subagent to read every modified file and its tests, check every `acceptance` item, audit calibrated Power of 10 + `REQ-SEC` invariants, and return a strict JSON verdict: `{"task_id":"T-XXX","verdict":"PASS"|"FAIL","findings":[...]}`.
3. **Act on Verdict:**
   - **If `FAIL`:** Fix every finding via TDD (`RED → GREEN → REFACTOR`) and re-run verification.
   - **If `PASS`:** Update ONLY that task in `.agents/state/features.json`: set `"status": "PASS"`, `"verified_by": "fresh-context-verifier"`, and append the exact command output summary + commit SHA to `"evidence"`.

## Verification
- Run `bun run tasks --validate` to confirm `.agents/state/features.json` remains schema-valid with zero broken dependencies.
