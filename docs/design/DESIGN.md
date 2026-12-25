---
name: Muejam Studio
description: Cairo Print editorial design system (paper, ink, iris, Cairo blue, night) with Alexandria + JetBrains Mono typography and a scoped dark Studio palette.
colors:
  primary: "#4300DB"
  primary-pressed: "#3500B3"
  iris-soft: "#EEE9FF"
  accent-cobalt: "#1F408A"
  accent-cobalt-deep: "#16306A"
  paper: "#F6F0E6"
  paper-raised: "#FBF8F2"
  paper-deep: "#EFE7DA"
  ink: "#1B1714"
  ink-muted: "#6B625B"
  oxblood: "#5C1B21"
  stage: "#111113"
  on-dark: "#F6F0E6"
  on-oxblood-muted: "#F3E2D6"
  studio-remove: "#9A3B1A"
  studio-remove-soft: "#FBEAE1"
  studio-add: "#1F5A45"
  studio-add-soft: "#DDF1E7"
  caption-iris: "#CFC4FF"
  caption-amber: "#F2B84B"
  caption-sage: "#79D6A4"
typography:
  display:
    fontFamily: "var(--font-alexandria-latin), var(--font-alexandria-arabic), sans-serif"
    fontSize: "clamp(2.75rem, 7vw, 5.5rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  body:
    fontFamily: "var(--font-alexandria-latin), var(--font-alexandria-arabic), sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0"
  label:
    fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0.04em"
  email-display:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "1.625rem"
    fontWeight: 400
    lineHeight: 1.15
  email-body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  email-label:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0.08em"
rounded:
  xs: "0.375rem"
  sm: "0.625rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  pill: "999px"
spacing:
  1: "0.25rem"
  2: "0.5rem"
  3: "0.75rem"
  4: "1rem"
  5: "1.5rem"
  6: "2rem"
  8: "4rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "0"
    padding: "0 1.25rem"
    minHeight: "2.75rem"
  button-primary-hover:
    backgroundColor: "{colors.primary-pressed}"
  button-studio:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "0"
    padding: "0 1.25rem"
    minHeight: "2.75rem"
  panel-studio:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    rounded: "0.95rem"
---

<!-- Frontmatter is indented YAML for Impeccable's DESIGN.md parser, so this file is excluded from Biome. -->

# Design System: Muejam Studio

> **Canonical Next design system (2026-12-25, T-057):** The active implementation for the Next.js 16 App Router frontend lives in `apps/web/src/styles/tokens.css`, `apps/web/src/styles/foundation.css`, `apps/web/src/styles/fonts.ts` and `apps/web/src/components/ui/**`. Colors are the flat Cairo Print palette (paper `#f6f0e6`, ink `#1b1714`, iris `#4300db`, Cairo blue `#1f408a`, oxblood `#5c1b21`, night `#111113`) with a scoped `[data-surface="studio"][data-theme="dark"]` dark palette. Typography is self-hosted **Alexandria** (Arabic + Latin) and **JetBrains Mono** via `next/font/local`; Instrument Serif/Sans and gradient wash paragraphs below describe the legacy Vite/Phase 0 direction retained only until T-072 and are superseded for new work.

## Overview

**Creative North Star: "Neo-Cairo editorial meets a quiet cutting room."**

The marketing site reads like a well-set independent magazine printed in Cairo: warm paper, dark
ink, one shared gradient system (`--gradient-paper`, `--gradient-deep`, `--gradient-oxblood`,
`--gradient-ink`, `--gradient-iris`) with quiet one-shot ambient washes, poster-scale Instrument
Serif headlines, italic cobalt accents, mono museum labels, arch-framed illustrated plates and
squared-off stamps. Auth previews pair the form with a per-mode arch plate; 405 mirrors 404's
two-column plate layout. The `/studio` preview carries the same paper, ink and iris into a working
editor: a bare app header over a warm paper-deep gradient backdrop, followed by four comfortably
sized framed panels separated by a paper gutter - a left Tools panel (`clamp(21rem, 24vw, 23.5rem)`)
with a vertical icon rail (Co-Director, Inspector), a center Preview panel, a right Media panel
(`clamp(18.5rem, 21vw, 21rem)`), and a full-width Timeline panel below. The home page's CutRoom
demo shares the same shell on a paper-deep gradient band: a bare CutRoom header, a left Steps panel
with a vertical Tighten / Style / Frame rail, the centered Preview panel, a right Sequence panel
listing the rough-cut inventory, and a full-width Timeline panel with its `Main scene` chip. The
shell follows the four-zone structure of modern browser editors such as OpenCut, translated into
Muejam's own palette. Brand palette only - no lime, no drifting ambient glows, no fake OS chrome.

**Key Characteristics:**

- Warm paper/ink surfaces with iris `#4300DB` for actions and focus, cobalt `#1F408A` for editorial voice.
- Restrained motion with one authored moment per interaction: 140–240 ms ease-out feedback, press
  color/border press feedback (no button transform), a sliding segmented indicator, one-shot
  success pulses instead of looping ambient motion, and a 12% slider-thumb stretch while dragging.
- Data and measurement use JetBrains Mono with tabular numerals; prose uses Alexandria.
- Honest, product-first UI: every visible control works; no decorative sliders or invented claims.

## Colors

Warm print palette across the whole product. Marketing dark bands and the video stage keep paper
text; the Studio preview itself stays on light paper surfaces.

### Primary

- **Iris** (`#4300DB`): primary actions, links, focus rings, selected controls and playhead on paper.
  White on iris 9.29:1; iris on paper 8.19:1; iris on ink 1.92:1 — never on dark.
- **Iris pressed** (`#3500B3`): hover/pressed primary buttons and active tool icons.
- **Iris soft** (`#EEE9FF`): quiet action fills, selected tiles and active rail buttons.

### Secondary

- **Cobalt** (`#1F408A`): italic headline accents, stamps, art-plate indexes on paper only (8.58:1
  on paper; 1.83:1 on ink — never on dark).
- **Cobalt deep** (`#16306A`): accent text on soft fills (10.52:1 on cobalt soft).
- **Cobalt soft** (`#E4EBF6`): editorial tint and bands.

### Neutral

- **Paper** (`#F6F0E6`): page background, `/studio` workspace gutter and inset wells.
- **Raised paper** (`#FBF8F2`): cards and the framed studio panels.
- **Deep paper** (`#EFE7DA`): bands, the studio stage `:root` backdrop and control tracks.
- **Ink** (`#1B1714`), **muted ink** (`#6B625B`): text on paper and panel titles.
- **Stage** (`#111113`): video monitor well only. **On-dark** (`#F6F0E6`): text over video.
- **Oxblood** (`#5C1B21`): editorial dark band on marketing pages. Secondary text on oxblood uses
  **rose paper** (`#F3E2D6`, 10.2:1 on oxblood) through `.on-oxblood`, never neutral grey.

### Studio status tones (light workspace)

- **Remove** (`#9A3B1A` on `#FBEAE1`): dead air, proposed removals (`−`), review ledger. ≥ 4.5:1.
- **Add** (`#1F5A45` on `#DDF1E7`): captions, applied edit (`+`, 4.0 s saved). ≥ 4.5:1.
- **Timeline clip pastels**: Bloom `#F7E6DE`, Tide `#E4EDF8`, City Eyes `#ECE8FA` with ink labels
  (≥ 7:1). Captions use the mint add tone; dead air uses the coral remove tone with a dashed border.
- **Caption accents** (`--cap-iris #CFC4FF`, `--cap-amber #F2B84B`, `--cap-sage #79D6A4`, paper
  white): used as text highlight over the dark video scrim only; swatches carry an ink outline so
  the colour is never the only cue.
- Status is never colour-only: pills, signs and text labels always travel together.

## Typography

**Display / Body / Label-Mono Fonts (T-057 canonical):** Alexandria Variable (self-hosted Latin + Arabic WOFF2 subsets) for display, UI and body; JetBrains Mono (self-hosted WOFF2) for timecodes, labels and measurements. No runtime Google Fonts or Fontsource imports. The transactional email (`emails/`) is the one exception: Georgia for its display line and Arial/Helvetica for body and labels, because email clients must not depend on downloaded web fonts or CSS font embedding.

### Hierarchy

- **Display** (Alexandria 700, clamp 2.75–5.5rem, lh 1.05, tracking -0.025em, balance): marketing hero and
  section headlines; italic accent clause carries the emotional half.
- **Panel title** (Alexandria semibold/bold, 1.25rem token `--text-h3`; flow heading `--text-h2`): studio tool,
  media and Inspector headings.
- **Body** (Alexandria, 1rem, lh 1.6, `--text-body`): marketing prose and ledes; `--text-lead` 1.125rem for ledes.
- **Label** (JetBrains Mono, 0.7–0.8rem, tabular numerals): plate indexes, timecodes, frame
  counts, track labels and zoom controls. Marketing and content labels never drop below 0.75rem.
- **No eyebrows.** Section headings carry their own context; decorative `01 / 02 / 03` indexes
  and kicker labels above headings are not part of the system.

## Layout

- Container `82.5rem` with `clamp(1rem, 4vw, 3rem)` gutters; 4 px spacing base; reading measure
  52ch (`--measure`) and 60ch for wide ledes (`--measure-wide`); legal prose stays at 52ch.
- `/studio` at ≥1200 px: shell up to `104rem` with a bare header directly on the backdrop (no outer
  card) and a workspace grid `"tools stage media" / "timeline timeline timeline"` with a 0.5rem
  gutter and four 0.95rem framed panels floating over the backdrop. Tools panel = 3.15rem icon rail
  + scrolling content; Preview panel = monitor bar, stage
  and transport toolbar (timecode left, playback centered, scrubber and shortcut hint below); Media
  panel = filterable 2-column bin, dead-air list and selected-clip details; Timeline panel spans the
  full width with a toolbar (Timeline + legend left, `Main scene` chip centered, clip/duration meta
  and zoom right) and a 5.1rem track-label column beside the zoomable lane.
- 768–1199 px: 3.3rem docked left/right rail panels, Tools and Media as mutually exclusive
  slide-over dialogs with focus trap and return, timeline full width below, compact app bar under
  1120 px.
- <768 px: stage panel → timeline panel → 3-button Media / Co-Director / Inspector switcher → active
  panel; the in-panel icon rail is hidden and the switcher owns tool selection.
- Home CutRoom demo (`#demo`) shares the same panel grammar on a paper-deep gradient band with
  soft cobalt and iris washes. ≥1200 px: Steps panel (`clamp(20rem, 24vw, 22rem)`, 4.35rem step
  rail + padded step content), Preview panel and Sequence panel (`clamp(17rem, 19vw, 18.5rem)`)
  on the top row, with a fixed row height (`calc(var(--cut-stage-h) + 8.45rem)`) so the Preview
  panel has no dead space below the scrubber and all three top panels align; the Sequence footer
  pins to the bottom, and Style/Frame actions stay sticky at the panel edge while content scrolls.
  <1200 px: viewer panel → timeline panel → horizontal step switcher + step panel → sequence panel.
  Stage heights are viewport-aware: `clamp(14rem, 25vw, 23rem)` on desktop, `clamp(16rem, 42vw, 23rem)`
  below 1200 px and `clamp(12.25rem, 62vw, 22rem)` on phones.
- Stage height is viewport-aware: `clamp(14rem, min(46vw, 40vh), 28rem)` so 1366×768 laptops keep
  all four panels in view (timeline bottom 736 px). Timeline zoom: Fit / 1.5× / 2× inside a
  horizontal scroll lane; click-to-seek is computed against the zoomed lane.
- Sections render in normal flow (no `content-visibility` skips) so direct scroll, browser find and
  accessibility scans always measure and hit real layout boxes. Gradient bands use the shared
  `--gradient-*` tokens plus a one-shot `ambient-wash` bloom on hero and closing sections.

## Elevation & Depth

Layered warm-tone shadows on paper (`--shadow-lift`, `--shadow-pop`). Each studio panel floats over
the paper-deep backdrop on a two-layer shadow (`0 1px 2px` ambient + `0 14px 30px -24px` direct) with
1 px translucent hairlines; the header controls sit directly on the backdrop. Depth inside panels
comes from tonal layering (raised-paper panel → deep-paper tool rail, toggle tracks and wells), 1 px
hairlines and white inset highlights rather than glow or blur. Panels are never nested inside
another card, and the video stage is the only dark surface inside the studio.

## Shapes

Pill buttons on marketing surfaces; 0.55–0.65rem radii for studio controls, 0.95rem for the
studio's framed panels and the video ratio frame, 0.48rem for timeline clips and 0.18rem for the
active-rail indicator. Arch shapes are reserved for editorial art plates and the CTA folio. Child radii stay
≤ parent radii.

## Components

- **Buttons** — marketing `.btn` (pill, iris fill or hairline outline); studio `.studio__btn`
  (rectangular 0.65rem radius, iris primary / white outlined secondary). Interactive controls press
  to 0.97 without tweening while held.
- **Tool rail** — OpenCut-style vertical icon rail inside the Tools panel with two toggle buttons
  (Co-Director, Inspector; `aria-pressed`), each a 2.4rem hit target; active state is a white pill
  with an iris icon and 0.18rem iris edge indicator. The compact mobile switcher is a 3-button
  segmented control with a sliding white indicator. CutRoom's Steps panel uses the same rail with
  three named steps (mono index + label, `aria-current="step"`), turning into a horizontal 3-button
  switcher below 1200 px.
- **Sequence panel (CutRoom)** — a flat rough-cut inventory listing clips and dead air in remove
  tone (struck through after Apply) with an `After tighten` target row, replacing nested cards with
  hairline row dividers; step CTAs and phase changes hand focus to the new step heading.
- **Preview transport** — three-column toolbar: mono timecode left, circular back/forward buttons
  around the iris Play/Pause button centered, and a full-width scrubber plus keyboard hint below.
- **Media tiles** — 2-column grid of buttons with poster thumbnails, mono index, title and duration
  badge; hover lifts 1 px and zooms the thumbnail 1.04 inside a clipped frame; selected uses a 2 px
  iris ring. Decorative metadata is hidden from the accessible name so the button is named by its
  clip title.
- **Timeline** — light pastel clip bars (`data-clip`) with ink labels, dashed coral dead-air blocks
  (struck through during review), mint caption beats (ghosted during review), ruler ticks, iris
  playhead cap and the centered `Main scene` chip; the studio adds Fit / 1.5× / 2× zoom in the
  toolbar. Lanes are flat (no nested card wells).
- **Inspector** — Selected clip facts, sequence summary, 3-up frame-shape picker with a fixed
  1.6rem icon slot so labels and hints share baselines across cards, numbered recipe list,
  caption-accent swatch group and a delivery card with the early-access CTA. Section dividers and
  a scroll fade keep the longer panel readable and comfortable.

- **Status pill** — dot + text, 200 ms colour transition on phase change.
- **Stamps / badges** — mono uppercase micro labels at 0.75rem minimum; badges never act as buttons.
- **Art plates** — framed illustration with hairline caption and cobalt index on paper.
- **Editorial lists** — OutcomeStrip is a flat ruled ledger; agency workflow and fit reasons are ruled
  columns, not icon-tile cards. Nested cards are flattened to dividers.

## Motion

- Entrances use `--ease-out` at 140–240 ms; exits run about 20% shorter (Studio tablet drawers open
  in 260 ms and close in 208 ms; backdrop 200/160 ms). Mobile nav and menus scale from 0.95 at the
  trigger origin. No bounce on everyday UI.
- Press feedback uses color/border changes only (no button scale/bounce/tilt, MOT-07). Slider thumbs
  may stretch to 1.12× horizontally while dragged with no transform transition during the hold;
  billing switches fade-rise in 180 ms; T-057 dialog/sheet/popover/toast entrances use 120-280ms
  tokens and transform/opacity only.
- Success icons in auth and waitlist pulse once (420 ms) and never loop. Scroll reveals use a
  240 ms ease-out; hero and closing gradient washes bloom once (`wash-bloom`, 1.1 s) and stop.
  `prefers-reduced-motion` removes every animation and transition.

## T-057 Component System, States & CSP Rules

- **Tokens:** `apps/web/src/styles/tokens.css` uses Tailwind 4 `@theme static`: `--color-paper`, `--color-paper-raised`, `--color-paper-deep`, `--color-ink`, `--color-ink-muted`, `--color-iris`/`-pressed`/`-soft`, `--color-on-iris`, `--color-cairo-blue`/`-deep`/`-soft`, `--color-oxblood`, `--color-on-oxblood-muted`, `--color-night`/`-raised`/`-deep`, `--color-stage`, `--color-on-dark`/`-muted`, status fg/bg/border pairs, caption accents, `--font-sans` (Alexandria Latin + Arabic), `--font-mono` (JetBrains Mono), `--text-display/h1/h2/h3/lead/body/small/label`, `--spacing: 0.25rem`, `--radius-xs..pill`, `--focus-ring-width: 2px`, `--motion-duration-fast/base/slow` (120/180/280ms), `--ease-standard`, `--ease-emphasized`.
- **Dark Studio scope:** `[data-surface="studio"][data-theme="dark"]` overrides surfaces to night `#111113`, text to warm paper `#f6f0e6`/muted `#cfc7bd`, focus to `#d5c9ff`, iris actions to `#b9a7ff` with `#111113` text, and status pairs to accessible dark tones. Iris/Cairo blue are never used as raw text/focus on dark.
- **Fonts:** `apps/web/src/styles/fonts.ts` calls `next/font/local` three times with separate Alexandria Latin/Arabic loaders (`weight: "100 900"`, explicit `unicode-range`, `adjustFontFallback: false`) plus JetBrains Mono 400; font files + OFL licenses live in `apps/web/src/styles/fonts/`. No `next/font/google`, Fontsource runtime import or `fonts.googleapis/gstatic` requests.
- **Components (`apps/web/src/components/ui/**`):** server-safe barrel exports `Button`, `IconButton`, `Field`, `Input`, `Select`, `Tabs`, `Dialog`, `Sheet`, `Menu`, `Tooltip`, `Toast`/`ToastRegion`, `Notice`, `Badge`, `Accordion`, `Table` (+ parts), `Progress`, `Skeleton`, `EmptyState`, `ErrorState`, `OfflineState`, `MediaFrame`, `DirectionProvider`, `RuntimeStyleGuard`. All have 44px targets, 2px focus rings, complete loading/disabled/empty/error/offline states where applicable, Lucide-only icons and logical-property layout.
- **Base UI 1.9.0 mapping:** Base UI backs `Button`, `IconButton`, `Field.Root`/`Field.Label`, `Tabs` (without `Indicator`) and `DirectionProvider`. Installed Base UI `SelectRoot`, `Progress`, `AccordionPanel`, `Dialog` portal/focus guards and Floating UI `Menu`/`Tooltip`/`Toast` positioners write inline `style` attributes (or prehydration inline scripts) incompatible with T-057's literal "zero inline style attributes" + strict `style-src 'self'` CSP. Therefore `Select` is a native `<select>` inside Base UI `Field`, `Dialog`/`Sheet` use native `<dialog>` with `showModal()`/Escape/focus trap/restore plus `html.mj-scroll-locked` background scroll locking, `Progress` uses native `<progress>` (always `aria-labelledby` its visible label), `Accordion` uses semantic button/section ARIA, `Menu`/`Tooltip` use non-portal CSS Anchor Positioning (`anchor-name`/`anchor-scope`/`position-anchor`/`position-area`) with `position-try-fallbacks` flips and viewport-clamped `@position-try` fallbacks so open overlays stay within 320–1440 viewports, and `Toast` uses an `aria-live` region; all are documented as the CSP-safe implementation of the same accessible primitives.
- **Interaction and accessibility refinements:** `Tabs` resolves direction from explicit `dir`, an enclosing `DirectionProvider`, or `document.dir` when callers omit it; `Tooltip` attaches `aria-describedby` to its focusable trigger while open and dismisses on `Escape` for hover and focus; `Menu` exposes selected options as `menuitemcheckbox` + `aria-checked` and focuses the last item on trigger `ArrowUp`; `Accordion` keyboard navigation skips disabled headers. All declarative JSX component files remain within the 150 LOC app cap.
- **Zero inline styles:** Source uses no `style={{...}}`, inline `<style>` or raw hex colors in components; `RuntimeStyleGuard` moves Next's App Router announcer `position:absolute` style attribute onto `.mj-route-announcer` so even the light DOM has zero `[style]` attributes. Verified in production Playwright with `securitypolicyviolation` collector.
- **Motion:** 120–280ms CSS transitions/keyframes with `transform`/`opacity` only, no button scale/bounce (color/border hover + focus ring instead), one-shot dialog/sheet/popover/toast entrances, skeleton pulse disabled under `prefers-reduced-motion` along with all animations/transitions (0.01ms). Sheet entrances use `--mj-sheet-enter-x`/`--mj-sheet-enter-y` so inline-start/inline-end sides enter from the anchored edge in both LTR and RTL (`:dir(rtl)`). Content is visible by default.
- **Harness:** `/{locale}/harness/design-system` is dynamic, `noindex`, returns `404` unless `MUEJAM_DESIGN_SYSTEM_HARNESS=1`; all demo copy is natively localized per locale (`harness-copy.ts`) and reusable primitives carry no hardcoded English defaults (`Dialog`/`Sheet` `closeLabel`, `Toast` `dismissLabel` and `MediaFrame` error/empty fallbacks are explicit caller-supplied strings). Tests cover EN/AR, LTR/RTL, light/dark Studio, axe AA, computed contrast including disabled/placeholder/status, keyboard focus traps/restoration, reduced motion, 320-1440 overflow, self-hosted font loading and zero CSP violations.

## Do's and Don'ts

- **Do** keep iris and cobalt off dark surfaces; they re-bind to paper inside `.on-dark`/`.on-oxblood`
  marketing scopes and never appear as text over the video stage.
- **Do** use logical CSS properties (enforced by the T-057 `design-system-guards` test scanning TS/TSX for physical utilities plus CSS review).
- **Do** gate hover motion behind `@media (hover: hover) and (pointer: fine)` and disable motion
  under `prefers-reduced-motion`.
- **Do** put every new user-facing string in `src/data/` and keep copy honest and specific.
- **Do** render `/studio` ready on the server; the loading skeleton exists only through the explicit
  `initialStatus="loading"` prop for tests and state previews.
- **Do** let the CutRoom top row grow with the tallest panel instead of clipping step CTAs inside a
  scroll region; keep headings free of eyebrows and decorative numbering.
- **Do** keep functional text at 12 px (0.75rem) or larger, use outcome-first plain copy without
  implementation notes, and verify every change with the release gates.
- **Don't** add drifting or looping ambient glows, gradient text, glass blur, fake OS window dots or
  decorative sliders that do nothing.
- **Don't** wrap the studio header and panels in a second outer card or nest cards inside panels;
  the shell is a bare header plus framed panels floating over the backdrop, with dividers for
  sections inside a panel.
- **Don't** put kickers or eyebrows above any heading; the heading and surrounding copy carry the
  context. **Don't** nest cards, stack a thick accent border on a rounded card, or add hover motion
  to something that is not interactive.
- **Don't** use colour as the only status cue, animate layout properties, or use `transition: all`.
- **Don't** ship invented testimonials, counts, urgency, contact details or payments.
