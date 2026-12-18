# ADR-0007: Two-Stage Editorial Verifier (`P0` Deterministic Hard Gate + `P1` Perceptual Critic)

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-AGT-04`, `REQ-AGT-05`, `REQ-AGT-06`, `T-008`

## Context
*Timeline-Bench* (`arXiv:2609.35143`, Sept 2026) proved that open-loop frontier coding agents resolve only **14.0% mean (26.8% best)** of realistic video-editing jobs (with human editors preferring reference edits **83.5%** of the time) because agents inspect transcripts/stills blindly without verifying temporal/editorial craft. However, shipping full multimodal video criticism in Weeks 1–12 inflates `P0` schedule risk.

## Decision
Partition verification across release tiers without changing interfaces:
1. **`P0` (Weeks 1–12) — Stage 1 Deterministic Rust Hard Verifier (`< 10 ms`):** Validates 0-flick AV sync, valid media types, non-blank luma ($\sigma_Y^2 > \epsilon$), `-1.0 dBTP` loudness bounds, and caption safe-zones before Visual Diff display.
2. **`P1` (Weeks 13–20) — Stage 2 Multimodal Perceptual Critic:** Renders cut-boundary contact-sheet triplets $(t_{\text{cut}} - 2\Delta f,\; t_{\text{cut}},\; t_{\text{cut}} + 2\Delta f)$ with bounded $K \le 2$ repair iterations and SHA-256 asset caching preventing duplicate AI spend.

## Alternatives Rejected
- **Open-loop agent execution:** Fails ~86% of non-trivial timeline craft tasks.
- **All-`P0` multimodal critic:** Jeopardizes the 12-week `P0` MVP ship date.

## Consequences & Verification
- **Tradeoff / Mitigation:** Stage 2 adds 1–3 s async review latency in `P1` → bounded by $K \le 2$ retries and SHA-256 asset caching.
- **Verification Gate (`T-008`, `T-032`):** Stage 1 catches 100% of injected synthetic defects (0-flick desync, blank frames, safe-zone violation) in `< 10 ms`.
