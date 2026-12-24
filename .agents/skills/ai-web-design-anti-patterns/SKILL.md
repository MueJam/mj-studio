---
name: ai-web-design-anti-patterns
description: Release-blocking hard rules and fresh-audit procedure for any web UI, page, component, design token, motion, copy, or AI feature surface. Use before building frontend work and again as an independent audit to catch AI-generated design anti-patterns (slop), accessibility failures, fake trust signals, generic layouts, performance leaks, and manipulative AI UX.
---

# AI Web Design Anti-Patterns (Hard Rules)

This skill is binding for every Muejam frontend change. It is not optional taste advice. A **Critical (C)** or **High (H)** violation blocks merge and release.

## Sources to read first

1. [Hard rules](../../../docs/design/AI_WEB_DESIGN_HARD_RULES.md) — the enforceable subset and Muejam-specific gates.
2. [Full anti-pattern catalog](../../../docs/design/AI_WEB_DESIGN_ANTI_PATTERNS.md) — IDs, severity, evidence, sources.
3. For the task at hand: [DESIGN.md](../../../docs/design/DESIGN.md), the approved truth matrix, and the real running product.

If a rule conflicts with an approved brand decision, the exception must be recorded in `docs/design/DESIGN.md`; there are no exceptions for Critical rules.

## Operating posture

- Start from **positive anchors**, not a ban list: Cairo Print palette (paper, ink, iris `#4300DB`, Cairo blue, oxblood, night), Alexandria + JetBrains Mono, supplied Cairo print/woodcut art, and real Muejam UI.
- Ask of every element: **what job is this doing?** If the answer is "it fills the template", remove it.
- Presence is not proof. Cards, gradients, icons and motion are valid when chosen for a reason; repeated defaults without purpose are the anti-pattern.
- Separate generation from auditing. Build, then inspect in a fresh pass with a different lens. Do not grade your own work as the only check.

## The 20 kill-first rules

1. `div`/`span` with click handlers instead of `<button>` / `<a>`. **C**
2. Secrets, API keys, tokens or database URLs in browser code. **C**
3. Low-contrast text, including placeholders, disabled states, gradients or glass. **H**
4. Missing keyboard support or focus management in dialogs/menus/selects. **C**
5. Fake statistics, testimonials or "Trusted by" logos. **H**
6. Placeholder/stock imagery instead of real product and people. **H**
7. Copy that could sit unchanged on a competitor's site. **H**
8. Scroll-jacking, or content invisible until a reveal script runs. **H**
9. Purple/indigo gradient backgrounds or gradient headline text. **T**
10. Default fonts (Inter/Roboto/Geist/Space Grotesk) for everything. **T**
11. Identical three-up icon cards, bento filler, cards inside cards. **T**
12. Emoji used as icons, nav prefixes or bullets. **T**
13. Decorative 01/02/03 numbering, eyebrow labels above every heading. **T**
14. Pill badge plus pulsing green dot above the hero. **T**
15. Auto-marquees, bouncing buttons, hover effects on non-interactive things. **M**
16. Tiny touch targets, missing viewport meta, features removed on mobile. **H**
17. Builder leftovers: default favicon, "Vite App" share copy, builder badges. **M**
18. Placeholder or missing Privacy/Terms on a sign-up or paid product. **H**
19. "AI-powered"/sparkle badge on features that are not usefully AI. **T**
20. Accepting the first AI output without a human editing and audit pass. **H**

## Hard gates by discipline

- **Semantics/a11y:** native elements; landmarks, heading order, labels, alt; visible `:focus-visible`; focus trap + restore + Escape in dialogs; icon-only buttons named; `aria-*` state only where needed; automated axe is never the only proof.
- **Responsive:** no horizontal overflow 320–1440 including in-between widths; ≥44px primary targets; dynamic viewport units and safe areas; adapt features on mobile, never amputate them. For Muejam Studio, full editing on supported phones/tablets and an explicit capability fallback when APIs are missing.
- **Motion:** content visible by default; native scrolling; at most one authored reveal; no ambient cursor glows or endless loops; reduced-motion fallback; animate `transform`/`opacity`; hover states only on interactive elements; no auto-advancing carousel without pause/control.
- **Visual anti-slop:** flat brand palette; approved typography; real product UI and one illustration direction; no identical card grids, border-plus-soft-shadow, colored side borders, glass/glow, sparkle/emoji icons, oversized thin headlines, two-tone headlines, generic serif-italic accent words, or arrows on every link.
- **Copy/trust:** concrete outcomes for solo creators and the agency path; native AR/EN copy (contemporary MSA with Egyptian warmth, never literal translation); only Live/Beta capabilities from the approved truth matrix; no invented proof, metrics, logos, testimonials or placeholder text; verb + object CTAs; no buzzwords, filler, "not X, it's Y" formulas or rhetorical-question heroes; no developer notes in the UI.
- **AI UX:** solve a real task; show what will change and cost; keep a non-AI path; allow interrupt, undo and review; show sources and limits; no forced sparkle buttons, hidden side effects, fake confidence or manipulative chat.
- **Performance/security:** no dead bundles; lazy media/tools; budgets measured on throttled mobile; zero console errors; no secrets in client code; CSP/COOP/COEP remain intact; PostHog only after consent via first-party proxy with no session replay of footage/voice/inputs.

## Audit procedure

1. **Read** the hard rules, full catalog, task acceptance and relevant existing UI.
2. **Inspect** the actual rendered pages in a browser at 375, 768, 1024 and 1440px, in AR RTL and EN LTR where applicable.
3. **Test** keyboard-only navigation, focus order and dialogs; reduced motion; disabled reveal JS; share preview; Network/bundle for secrets and third-party leakage; console errors; Lighthouse/axe.
4. **Run** the automated checks available in the repo: `bun run check`, route/contract tests, Playwright, axe, Lighthouse budget. An AI model's claim of accessibility is not evidence.
5. **Report** every finding as:

```text
path/to/file.tsx:42 [ACC-08][H] Focus ring is removed with no replacement → restore :focus-visible ring on control
```

6. **Block** merge if any C/H finding remains. List the fixed IDs and the verification evidence. If a finding is a T/M tell, either fix it or state why the element has a real job.

## Muejam-specific checks

- Bilingual parity is mandatory: `/ar` and `/en` ship together; no untranslated keys, hardcoded UI copy, or physical left/right layout assumptions.
- New UI lives in the Next.js App Router structure defined by Developer D tasks; legacy Vite/dual-HTML CSS is not a reference.
- Studio: preserve `crossOriginIsolated === true`, 0 React renders/s during playback, zero leaked `VideoFrame`/`AudioData` handles, and documented JS/media budgets.
- Real product captures/UI only. AI-generated product illustrations are allowed only as clearly illustrative art, approved by the owner, with no fake text, logos or fake product screenshots.
- Every frontend task completion note cites the hard-rule IDs checked and the command/browser evidence produced.

## 10-minute pre-launch review

1. Tab through the whole page: visible focus, every control usable.
2. Resize 375 → 1440 incl. in-between widths; enable reduced motion; test a real phone if Studio is touched.
3. Block reveal JS: is content still visible?
4. Search bundle/Network for keys, tokens, database URLs and unapproved third parties.
5. Run Lighthouse mobile + axe; do a short manual screen-reader pass.
6. Search for brackets, `lorem`, old years, builder names, default favicon.
7. Share the link in a chat app: is the preview correct?
8. Read every claim, number, testimonial and logo: is each real and provable?
9. Check legal pages, contact details and embeds.
10. Ask: could this page belong to a different business? If yes, rewrite the first screen.
