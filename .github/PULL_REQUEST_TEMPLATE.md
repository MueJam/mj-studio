## Task & SRS Traceability
- **Task ID:** `T-XXX` (`.agents/state/features.json`)
- **SRS Requirements:** `REQ-...`

## Verification Checklist
- [ ] **TDD Evidence:** Failing test written first (`RED`), minimal passing implementation (`GREEN`), refactored cleanly.
- [ ] **Calibrated Power of 10 + DOD/SOLID:** `<= 60` LOC logic/Rust fns (`<= 150` LOC JSX), `<= 400` LOC file cap, types-first invariants, zero warnings.
- [ ] **Checks Green:** `bun run check`, `bun run test`, `bun run rust:check`, `bun run rust:test`.
- [ ] **Fresh-Context Verifier:** Read-only verifier signed off before flipping `features.json` to `PASS`.
- [ ] **Handoff:** Updated `docs/PROGRESS.md` (and pruned `MEMORY.md` if needed).
