# Research brief — Muejam Studio site and Studio preview

This brief connects the design and engineering decisions in this repository to established
principles from psychology, linguistics, colour science, accessibility and performance. It is a
working reference for future changes, not a claim of primary user research: no formal usability
study has been run yet, so every mapping below is a reasoned hypothesis to validate after launch.

## 1. Audience and conversion psychology

**Primary audience.** Solo creators who publish weekly. Their constraint is not ambition; it is
the three hours between finishing a recording and pressing publish. The site therefore sells the
outcome ("Ship it weekly", "Go make the video") and removes tool-hopping, not creative control.

**Cognitive load (Sweller).** Every extra subscription, tab and setting competes for the same
working memory as the edit. The home page names that cost in the hero lede and answers it with
three outcomes — one timeline, a Co-Director that shows its work, footage that stays private —
before any pricing. The outcome strip is capped at three cards so the first scroll reads as a
summary, not a feature catalogue.

**Friction and commitment (Cialdini; Fogg).** The lowest-friction action is one field: email.
The waitlist puts email first, role second, and intent as three plain cards. Higher-commitment
actions — `$99` Founding Creator Pass and `$299` Agency Pilot — are opt-in intents on the same
form, clearly marked "No card charged today". No payment, countdown or fake seat counter is
invented: "25 seats per batch" is a planning number, and the build-log block states plainly that
the waitlist is still a preview form.

**Agency and procedural fairness.** Creators fear losing control to automation. Both the CutRoom
demo and `/studio` make AI changes reviewable: propose → inspect a before/after ledger and diff
→ Apply or Discard. Nothing moves until the person approves it. This turns "AI editing" from a
black box into a visible, reversible proposal.

**Honesty as trust.** No testimonials, customer counts, ratings, stock photos or urgency. The
build log ("Live now / In progress / Next"), the preview badges on auth pages, and the
"Preview build" waitlist notice trade hype for credibility. Processing fluency research suggests
specific, concrete claims are easier to trust and recall than superlatives; the copy prefers
numbers (`13.5 s → 9.5 s`, `$99` vs `$180`, three clips) over adjectives.

**Where it lives.** `src/components/sections/Hero.astro`, `OutcomeStrip.astro`,
`FounderNote.astro`, `FinalCta.astro`, `PricingPreview.astro`, `src/pages/early-access.astro`,
`src/data/waitlist.ts`, `src/data/plans.ts`.

## 2. Linguistics and verbal identity

**The name.** Muejam comes from Arabic _muʿjam_ (معجم): a lexicon, a dictionary — a place where a
language is gathered, ordered and kept close at hand. The founder note renders it in a
`<span lang="ar" dir="rtl">` with the OS Arabic fallback (no Arabic webfont is loaded, protecting
the four-file font budget) and explains the metaphor in one sentence.

**The language metaphor.** "Video is a language. Edit it like one." frames editing as cutting
dead air, keeping the good stuff, and building clean caption beats — the same way a writer trims
prose. This metaphor is not decoration: it organises the product vocabulary (Recipes, Brand Kits,
caption beats, Co-Director, rough cut) and gives headings a consistent grammatical shape.

**Voice rules.**

- Verb-first, two-beat headlines: "Cut the dead air. / Ship it weekly." The serif italic accent
  carries the emotional clause; the roman line carries the concrete promise.
- Short sentences, active voice, second person. Reading level is kept practical; technical
  implementation words are banned outright and enforced by `budget-check.mjs` and tests.
- Specific numbers and named artefacts instead of vague scale words: "Three short films, one
  rough cut", "0:13.5 → 0:09.5".
- Every preview is labelled as a preview. No claim depends on a feature that has not shipped.
- English only in shipped UI copy, except the single Arabic etymology span.

**Typography as grammar.** Instrument Serif (display, 400 roman and italic, 2 files) carries
editorial voice; Instrument Sans Variable (1 file) carries UI and body text; JetBrains Mono (1
file) carries timestamps, labels, frame counts and compact metadata. Together they total 92.2 KB
across four Latin WOFF2 files. Mono labels act like annotations on a drawing: they mark context
("PLATE 02", "TAKES 3", "PROPOSED EDIT") without competing with the headline.

**Where it lives.** `src/data/*.ts` (all public copy), `src/components/sections/FounderNote.astro`,
`src/styles/tokens.css` (font stacks), `src/styles/fonts.css`.

## 3. Colour science and contrast

**Paper and ink.** The base palette is warm paper (`#F6F0E6`), raised paper (`#FBF8F2`) and deep
paper (`#EFE7DA`) with warm ink (`#1B1714`) and muted ink (`#6B625B`). Low-chroma warm surfaces
reduce glare and associate the site with print and editorial books, which suits a long-scroll
reading page and lets saturated action colours stand out.

**Iris is for action.** Iris `#4300DB` is sampled from the brand mark. It marks primary actions,
links and focus rings. Measured WCAG 2.2 contrast:

| Pair          | Ratio  | Use                                |
| ------------- | ------ | ---------------------------------- |
| White on iris | 9.29:1 | Primary button text                |
| Iris on paper | 8.19:1 | Links and inline accents           |
| Iris on ink   | 1.92:1 | **Never** — fails on dark surfaces |

**Cobalt is for editorial voice.** Cobalt `#1F408A` is the single extra accent, sampled from the
Bab Zuwayla plate. It colours italic headline accents, stamps and art-plate indexes on paper. On
dark or oxblood scopes both accents re-bind to paper via the `.on-dark` and `.on-oxblood` token
scopes, so `--color-accent` can never resolve to a failing pair inside dark components.

| Pair                       | Ratio   | Verdict           |
| -------------------------- | ------- | ----------------- |
| Cobalt on paper            | 8.58:1  | Pass              |
| Cobalt on raised paper     | 9.18:1  | Pass              |
| Cobalt deep on cobalt soft | 10.52:1 | Pass              |
| White on cobalt            | 9.73:1  | Pass              |
| Cobalt on ink              | 1.83:1  | **Never** — fails |

**OKLCH overrides.** Where supported, `@supports (color: oklch(0 0 0))` re-declares the palette in
OKLCH so lightness steps behave perceptually evenly while keeping the same sRGB targets. Semantic
roles (`--color-bg`, `--color-text`, `--color-accent`, `--action-*`, `--focus-ring`) sit between
raw values and components, so a scope change never requires touching a component.

**Light editing surfaces, dark video stage.** The home CutRoom demo and `/studio` preview share the
same warm light editing-room system as the marketing site: a bare header above framed raised-paper
panels over a paper-deep backdrop band with soft cobalt and iris washes, ink text and iris actions.
Only the video stage stays dark (`#111113`), so footage carries the monitor while every surrounding
control keeps paper contrast. Status uses paired text and colour (rough cut / proposed edit /
tightened cut, `−` / `+` diff signs), never colour alone. Dead air and removals use `#9A3B1A` on
`#FBEAE1`; captions and additions use `#1F5A45` on `#DDF1E7`; timeline clips use light pastels
(`#F7E6DE`, `#E4EDF8`, `#ECE8FA`) with ink labels that clear 7:1. Both shells follow the four-zone
layout of browser editors such as OpenCut, translated into the paper/ink system: `/studio` uses an
icon-rail Tools panel, a centered Preview panel, a Media panel and a full-width Timeline panel;
CutRoom uses a step-rail Steps panel, the same Preview panel, a Sequence inventory panel and the
full-width Timeline panel with its centered `Main scene` chip.

**Where it lives.** `src/styles/tokens.css`, `tests/unit/contrast.test.ts`,
`src/pages/design-system.astro`, `src/components/interactive/demo.css`,
`src/components/studio/studio.css`.

## 4. Layout, focus and target sizing

**Grid and rhythm.** A 4 px spacing scale, an `82.5rem` container and a `52ch` reading measure
(`60ch` for wide ledes) keep editorial pages readable. Poster-scale headlines sit beside compact
mono annotations; art plates use a fixed `4 / 5` frame with an explicit `aspect-ratio` so images
never shift layout. All sections render in normal flow - no `content-visibility` skips - so direct
scroll, find and axe hit real boxes. Shared gradient tokens (`--gradient-paper`, `--gradient-deep`,
`--gradient-oxblood`, `--gradient-ink`, `--gradient-iris`) carry a quiet warm light across every
route, with a one-shot `ambient-wash` bloom on hero and closing bands. The CutRoom shell uses
`clamp(20rem, 24vw, 22rem)` Steps and `clamp(17rem, 19vw, 18.5rem)` Sequence columns with a fixed
desktop row height (`calc(var(--cut-stage-h) + 8.45rem)`) so Preview never shows a blank strip in
Style; Studio panels use `clamp(21rem, 24vw, 23.5rem)` Tools and `clamp(18.5rem, 21vw, 21rem)`
Media. Frame-shape cards share a fixed icon slot and balanced two-line hints. No eyebrow labels,
decorative `01 / 02 / 03` numbering, nested cards, gradient card fills or hover lift on
non-interactive items.

**Targets (Fitts's law; WCAG 2.2).** Primary controls are at least 44 px tall (`.btn`,
`.cutroom__play-btn`, `.studio__play-btn`, mobile menu toggle, form inputs). Pointer targets never
go below 24 px. Mobile tests measure the bounding boxes of navigation, hero, CutRoom and Studio
controls rather than trusting CSS intent.

**Focus.** `:focus-visible` draws a 2 px ring with a 2 px offset; the ring colour comes from
`--focus-ring`, which flips to paper inside `.on-dark`, `.on-oxblood` and `.final-cta`; the light
Studio shell keeps iris on paper. The skip link targets `#main` on marketing pages and
`#studio-workspace` on `/studio`. On `/studio`, single-key shortcuts (`Space`, `J`, `K`, `L`) can
be turned off with a visible toggle, never fire while typing in a form field or while a tablet
drawer is open, never override `Ctrl`/`Meta`/`Alt`, and Space defers to buttons, links, toggle
buttons and sliders (WCAG 2.1.4).

**Logical properties.** `bun run check:logical` fails the build on physical `left`/`right` box,
inset, radius or text-align properties. The timeline axis is the only intentional LTR exception,
marked with `/* physical-ltr-ok */`, so the site can be localised later without a CSS rewrite.

**Where it lives.** `src/styles/global.css`, `scripts/check-logical.mjs`,
`src/components/sections/FinalCta.astro`, `src/pages/studio.astro`, `tests/e2e/responsive.spec.ts`.

## 5. Interaction, states and motion

**Progressive disclosure.** The home page reveals one idea per section and reveals blocks on
scroll only when motion is allowed; `prefers-reduced-motion` makes every block visible
immediately. The Studio preview renders ready on the server with an eager stage poster and a
locked ratio — there is no synthetic boot wait; a loading skeleton exists only through the explicit
`initialStatus="loading"` prop for tests and state previews. Empty and error states stay explicit
with a recovery path when media fails, and tablet Tools/Media panels open as mutually exclusive
modal drawers with focus trap and return.

**State machines, not ad-hoc flags.** `src/lib/demo-machine.ts` owns the CutRoom and Studio logic:
13.5 s rough cut → 9.5 s tightened cut in 3.2 s / 3.8 s / 2.5 s clips with 2.2 s + 1.8 s gaps,
caption beats, recipes, accents and aspects. Screens only render state, which makes behaviour
testable in Vitest and identical between the CutRoom demo and `/studio`.

**Feedback.** Play, pause, apply, discard, inspect, recipe, accent, aspect and zoom changes are
announced through a polite live region. Toggle buttons (tool rail, mobile switcher, shortcuts,
tile selection, zoom) show pressed state with `aria-pressed`; option pickers use native radios;
status pills pair colour with text, so colour is never the only cue.

**Motion floor.** Interactive feedback stays between 140–240 ms with ease-out entrances and exits
about 20% shorter than entrances (Studio tablet drawers 260 ms open / 208 ms close; backdrop
200/160 ms). Buttons and tiles press to 0.97 without tweening while held; slider thumbs stretch
12% horizontally while dragged; the mobile sheet scales from 0.95 at its trigger origin; play/pause
icons crossfade with a 160 ms fade, scale and 2 px blur; billing state swaps fade-rise in 180 ms;
list rows stagger 30 ms; auth and waitlist success icons pulse once (420 ms) and never loop. There
is no bounce, only compositor-friendly transforms and opacity, and `prefers-reduced-motion` removes
all of it.

**Where it lives.** `src/lib/demo-machine.ts`, `src/lib/studio-keys.ts`,
`src/components/interactive/`, `src/components/studio/`, `src/layouts/BaseLayout.astro`,
`src/components/sections/AuthPreview.astro`, `src/pages/404.astro`, `src/pages/405.astro`.

## 6. Performance and honesty as design constraints

Speed is part of the promise ("fast", "ten minutes"). The release gates encode it:

- Home transfer ≤ 380 KB and initial JS ≤ 10 KB gzip; the CutRoom island loads only near the
  viewport, with its own code ≤ 15 KB gzip and total ≤ 80 KB gzip (React 19 renderer included;
  the 70 KB plan target is disclosed as a Note).
- `/studio` has its own isolated JS cap of 140 KB gzip (own code plus renderer) and uses
  `client:load`; measured around 87 KB total (23 KB own + 64 KB React renderer) with 0 ms mobile TBT.
- Four Latin WOFF2 fonts, 92.2 KB total; video and poster files each ≤ 350 KB.
- Lab LCP ≤ 1.8 s, CLS ≤ 0.02 and TBT ≤ 100 ms on every indexable page, measured as the median of
  three Lighthouse mobile runs.
- No backend, payments, analytics or third-party scripts. Waitlist and auth previews keep entries on
  the page or in this browser and send nothing; auth previews never store or transmit credentials.
  Copy states this in plain outcomes, without endpoint, validation or storage jargon.

## 7. Founder vision → system mapping

| Vision phrase                               | Design/engineering decision                                                                               | Token or component                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| "Video is a language"                       | Editorial serif/italic dualities, plate captions as museum labels, lexicon etymology                      | `--font-display`, `.art-plate__caption`, `FounderNote.astro`  |
| "Clear, structured, and fast"               | Mono annotations, visible state machines, strict JS/transfer budgets                                      | `--font-mono`, `demo-machine.ts`, `budget-check.mjs`          |
| "Cut the dead air"                          | Coral removal tone, dashed dead-air blocks, before/after ledger                                           | `.cutroom__gap`, `.studio__gap-block`, `--st-remove-soft`     |
| "Keep the good stuff"                       | Apply/discard review flow, "Keep every take" copy, reversible proposals                                   | `proposeTighten`, `applyTighten`, `discardDiff`               |
| "Footage stays private on your own machine" | "Nothing uploads" preview notices, local-only previews, no third-party scripts, plain-text email fallback | `WaitlistForm.tsx`, `AuthPreview.astro`, `emails/README.md`   |
| "Cairo to your cutting room"                | Bab Zuwayla and rooftop plates, arch motifs, cobalt sampled from the art                                  | `src/assets/art/`, `--cobalt`, `Hero.astro`, `FinalCta.astro` |
| "Looks intentional"                         | Poster-scale headlines, stamp badges, measured contrast, consistent 4 px rhythm                           | `.stamp`, `--display-*`, `tests/unit/contrast.test.ts`        |

## 8. Open questions to validate

1. Does the email-first form convert better than a plan-first layout for solo creators? Measure
   after the real endpoint ships; do not add scarcity devices in the meantime.
2. Is the `$99` Founding Creator Pass explained clearly enough on first read? Test with five
   target creators before charging anyone.
3. Does the `/studio` preview set accurate expectations for the shipped editor? Gather task-based
   feedback on the Co-Director and Inspector flows.
4. Do labels like "Recipe" and "Co-Director" land without explanation? Track FAQ questions at
   launch and revise copy in `src/data/`.
5. Re-run Lighthouse on real Cloudflare Pages hosting to confirm lab numbers hold in production.
