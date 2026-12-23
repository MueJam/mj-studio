# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Solo creators who publish video weekly (YouTube, Shorts/Reels) and edit alone. Secondary audience:
agencies and client editors evaluating the Agency Pilot. Visitors arrive skeptical of AI editing
tools that hide footage in a cloud or take over the edit.

## Product Purpose

Muejam Studio is a browser video studio that treats video like language: cut dead air, add clean
caption beats, reuse a consistent look, and keep footage on the creator's own machine. Success is
a weekly upload that looks intentional without three hours of software wrestling.

## Positioning

AI helps only as far as the creator allows: the Co-Director proposes a diff (trim dead air, add
caption beats) and nothing lands until the person chooses Apply or Discard. Editing starts from the
words, keeps every take reversible, and keeps raw footage local.

## Operating Context

Marketing pages explain the product and collect a one-field early-access email waitlist (plus
optional high-intent Founding Creator Pass and Agency Pilot interest). A noindex CutRoom demo and a
noindex `/studio` workspace preview let visitors try the real interactions on three sample clips.
Everything is pre-launch: accounts, exports, payments and the live waitlist endpoint are not
connected yet, and the site says so plainly.

## Capabilities and Constraints

- Confirmed preview behaviour: three clips (`bloom` 3.2 s, `tide` 3.8 s, `city` 2.5 s), two
  dead-air gaps (2.2 s + 1.8 s) for a 13.5 s rough cut; applying the tighten edit yields 9.5 s
  with three caption beats. Recipes, caption accents and 16:9 / 9:16 / 1:1 frame shapes are real
  preview controls.
- Static Astro 7 output + React 19 islands, Bun 1.3.3, TypeScript strict, vanilla CSS tokens, no
  new runtime dependencies, no backend, payments, analytics or third-party scripts.
- Hard budgets: home transfer ≤ 380 KB, initial JS ≤ 10 KB gzip, CutRoom island own ≤ 15 KB /
  total ≤ 80 KB gzip, `/studio` isolated JS ≤ 140 KB gzip, 4 Latin WOFF2 fonts ≤ 120 KB, media
  ≤ 350 KB per file, lab LCP ≤ 1.8 s, CLS ≤ 0.02, TBT ≤ 100 ms on indexable pages.
- 14 routes: 7 indexable marketing pages and 7 noindex preview/error routes (`/design-system`,
  `/404`, `/405`, `/sign-in`, `/sign-up`, `/forgot-password`, `/studio`).
- Open decisions: real waitlist endpoint, contact email, legal review, domain confirmation,
  production 405 handling on Cloudflare Pages.

## Brand Commitments

- Name: Muejam Studio, from Arabic _muʿjam_ (معجم, lexicon). "Video is a language. Edit it like
  one."
- Voice: direct, calm, concrete, honest. No hype, invented testimonials, counts, urgency, or
  stock imagery. Banned jargon: WebGPU, WebCodecs, WASM, Rust, OPFS, Code Mode, agent-native,
  zero-copy, local-first, Flicks, SDK.
- English only in shipped UI, except the single `معجم` etymology span.
- Brand vectors: squircle iris tile mark `#4300DB` + `currentColor` wordmark. Iris is for actions,
  links and focus on paper only; cobalt `#1F408A` is the editorial accent on paper only; neither
  is ever used for text or borders on dark/oxblood. `/studio` is brand palette only — no lime.

## Evidence on Hand

- Master brand SVGs (`src/assets/brand/`), approved Cairo and rooftop plates
  (`src/assets/art/`), optimized demo clips and posters (`src/assets/video/`), self-hosted fonts
  (`src/assets/fonts/`).
- Design research mapping in `docs/RESEARCH_BRIEF.md`; contrast pairs in
  `tests/unit/contrast.test.ts`; measured budgets/Lighthouse results in `docs/PROGRESS.md`.
- Absent and not to be fabricated: real testimonials, customer counts, press, contact email,
  postal address, payments, live accounts.

## Product Principles

1. **The creator approves every edit.** AI proposes; the person applies or discards. Every take
   stays reversible.
2. **Footage stays on the creator's machine.** Say "nothing uploads" only where it is true, and
   never invent cloud claims.
3. **Cut dead air, keep the good stuff.** Remove friction and filler from both the edit and the
   interface.
4. **Show real things.** Working controls, real numbers, honest preview badges; no decorative
   sliders or fake OS chrome.
5. **Fast is part of the promise.** Performance budgets are release gates, not aspirations.

## Accessibility & Inclusion

WCAG 2.2 AA target: verified contrast, 44 px primary / 24 px minimum targets, visible focus rings,
skip links, logical CSS properties, keyboard-operable controls with guarded single-key shortcuts,
reduced-motion variants, accessible validation and announced state changes. Automated axe checks
cover every route plus key interactive states.
