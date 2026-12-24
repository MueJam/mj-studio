# AI Web Design Hard Rules (Release-Blocking)

> Enforceable subset of [AI_WEB_DESIGN_ANTI_PATTERNS.md](./AI_WEB_DESIGN_ANTI_PATTERNS.md) (full catalog, severity IDs, evidence and sources). These rules bind every page, component, token, motion, copy change and AI-feature surface in Muejam. Severity follows the catalog: **C** critical, **H** high. Unresolved **C/H** rules block merge and release. Brand exceptions require written approval in [DESIGN.md](./DESIGN.md); no exception is allowed for Critical rules.

## 1. Never ship (Critical)

| ID | Hard rule | Proof |
|---|---|---|
| `ACC-01/02` | Real `<button>` / `<a>` for actions and links; landmarks, lists and heading hierarchy are semantic — no clickable `div`/`span`, no div soup. | axe + manual DOM review |
| `ACC-04/05/06/07` | Native semantics first; expose `aria-expanded`, `aria-controls`, `aria-current`, `aria-selected`; every control works by keyboard; dialogs/menus trap and restore focus and close on Escape. | keyboard-only Playwright pass |
| `ACC-08/09/10` | Visible `:focus-visible`; visible `<label>` and associated errors; icon-only controls have accessible names; decorative SVGs are hidden. | axe + keyboard + screen reader |
| `SEC-01/02/04` | No API keys, tokens, database URLs or credentials in client JS/HTML; no permissive public DB access; no backups or database files in web root. | bundle/Network scan + review |
| `PRF-07` | Zero uncaught JavaScript errors or failed critical requests on load. | browser console/Network in E2E |
| `TRU-06` | Real Terms and Privacy pages exist wherever sign-up, pricing or purchase exists; no placeholders. | content review |

## 2. Accessibility, responsive and performance (High)

- **Contrast:** body/UI text ≥ 4.5:1 in every state, including placeholder, disabled and text on glass/gradients (`COL-08/11`). Check each theme separately.
- **Targets and viewport:** viewport meta present; primary touch targets ≥ 44px with spacing (`MOB-01/03`); no horizontal overflow at 320–1440px, including in-between widths (`MOB-02/04`); use dynamic viewport units and safe areas (`MOB-06/08`).
- **Mobile is adaptation, not amputation:** never hide critical features on phones (`MOB-05`, `UXP-06`). Muejam requires full Studio editing on supported phones/tablets; unsupported browsers get an explicit capability path, not a broken editor.
- **Content is visible by default:** never leave content at `opacity: 0` waiting for a reveal script (`MOT-02`); no scroll-jacking (`MOT-03`); at most one authored scroll reveal (`MOT-01`); motion respects `prefers-reduced-motion` (`MOT-11`); animate `transform`/`opacity`, not layout (`MOT-09`).
- **Interaction honesty:** hover styles only on interactive elements (`MOT-06`); buttons do not move, bounce or tilt (`MOT-07`); no hover-only functionality (`MOT-12`); no auto-advancing carousel/marquee without user control (`MOT-05/13`).
- **Performance:** optimize and lazy-load images/media (`PRF-01`); no dead CSS/JS on every page (`PRF-02`); no duplicate/conflicting libraries (`PRF-03`); baseline Lighthouse/WebPageTest on throttled mobile before release (`PRF-04/06`).
- **SEO and metadata:** unique title/meta/OG per indexable page (`SEO-01/02`); one H1 and logical heading order (`SEO-04`); real alt text (`SEO-07`); complete sitemap (`SEO-06`); no builder defaults or stale years (`SEO-08`, `SCF-*`).

## 3. Truth and trust (High)

- No invented statistics, ratings, counts, testimonials, customer names, logos or "trusted by" strips (`TRU-01..04`, `CPY-14`). Only verifiable facts from the approved truth matrix.
- Show real product UI, not fake screenshots or impossible metrics (`IMG-02/06`); no placeholder avatars, logos, stock 3D or unrelated imagery (`IMG-01/07/10`).
- Every claim, price, contact detail and legal statement is checked against the live catalogue/source (`TRU-07`, `CPY-14`); no claiming unshipped or Beta capability as live.
- No "AI-powered"/"smart" claims for features that are not AI or not real (`CPY-16`).

## 4. Identity: kill generic AI tells

**Positive anchors first:** Cairo Print palette (paper, ink, iris `#4300DB`, Cairo blue, oxblood, night), Alexandria + JetBrains Mono, supplied Cairo print/woodcut art, real Muejam UI. Every element must earn its place; unexamined repetition is the anti-pattern, not the element itself.

| Area | Kill on sight |
|---|---|
| Color | Purple/indigo gradient backgrounds, gradient headline text or numbers, neon glow, radial ambient hero halo, default glassmorphism, cream/amber landing by reflex (`COL-01..06`, `DEC-01/04`). Brand iris is used flat; Cairo Print paper is approved. |
| Type | Default font for everything, italic-serif accent word in a sans headline, mono as decoration, billboard-thin oversized headlines, two-tone headlines, eyebrow labels above every heading, all-caps body, centered everything, choppy 2–6-word fragments (`TYP-01..16`). |
| Layout | Stock hero → logo strip → 3 features → steps → testimonials → 3 pricing tiers → FAQ skeleton; identical 3/4-up icon cards; forced threes; bento padding; card-inside-card; every section the same stack; decorative "01/02/03" or hero stat tiles (`LAY-01..11`, `DEC-04/05`). |
| Surfaces | Every item boxed; same radius/border/soft shadow everywhere; border plus wide shadow; colored left/top card border; blobby radii; hard-offset slop (`CRD-01..09`). |
| Icons | Emoji as icons/bullets; large icon tile above every heading; untouched mixed icon styles; sparkle badges on non-AI features; unlabeled icon-only controls; arrows on every link (`ICO-01..06`, `DEC-06`). |
| Imagery | Waxy AI illustration, mixed illustration styles, garbled text in images, rough hand-coded mascot SVGs, product floating on a gradient, heavy overlays, meaningless alt (`IMG-03..13`). |
| Copy | Buzzwords (seamless, unlock, elevate, supercharge, unleash, next-gen, world-class, enterprise-grade); "not X, it's Y" formulas; rhetorical-question heroes; em-dash/semicolon overuse; AI filler words (quietly, real, friction, clarity, momentum); generic CTAs (Get Started / Learn More everywhere); repeated blurbs; lorem/brackets/stale year; developer notes in UI (`CPY-01..16`, `DEC-11`). Verb + object CTAs; sentence case; concrete outcomes for solo creators and agencies. |

## 5. AI features inside the product

- AI appears only where it removes a real task; it has an obvious off/bypass path (`AIX-01`); no sparkle button bolted onto every row (`AIX-03/06`).
- Show what the AI will change and what it costs before running (`AIX-02`); use a form/button when chat adds friction (`AIX-04`); never remove the non-AI path (`AIX-05`).
- Every AI action is interruptible, undoable and reviewable (`AIX-09`); sources/evidence are visible where answers rely on data (`AIX-08`); limits and uncertainty are stated (`AIX-11`); no confident claims without live data (`AIX-12`).
- No manipulative chat, engagement traps, fake empathy, privacy intrusion or coercive monetization (`AIX-14/15`); bilingual/AI interfaces pass the same a11y gates (`AIX-17`).

## 6. Muejam-specific gates

- **Bilingual parity:** `/ar` and `/en` ship together; native copy (contemporary MSA with Egyptian warmth), no literal translation, no hardcoded UI strings, RTL uses logical properties and passes visual/a11y checks.
- **Frontend architecture:** Next.js App Router + strict CSP/hash-or-nonce, COOP/COEP/CORP and hard navigation around `/studio/*`; `apps/web` never imports `@muejam/db` or secrets.
- **Studio invariants:** `crossOriginIsolated === true`; 0 React renders/s during playback; no leaked `VideoFrame`/`AudioData` handles; documented JS/media budgets enforced in CI.
- **Analytics:** PostHog loads only after explicit consent through the first-party proxy; no session replay of footage/voice/inputs; no PII in event properties.
- **Every frontend task/DONE claim:** cite which hard rules were checked and attach fresh verification evidence, not AI self-assessment.

## 7. Mandatory audit before commit

1. Build from positive anchors, then run a **fresh** audit pass against this file and the full catalog (`PRO-08`).
2. Use the `ai-web-design-anti-patterns` skill for the audit; then `web-design-guidelines` for UI code, `review-animations` for motion, plus `axe-core/playwright` and Lighthouse.
3. Manually tab through every flow, test 375px → 1440px plus in-between widths, enable reduced motion, disable reveal JS, inspect Network/bundle for secrets, and check a share preview.
4. Output findings as `file:line [ID][severity] problem → fix`. Fix all **C/H** findings and any repeated **T** tells before merging.
5. When invoking the skill, read the full catalog and this file; do not rely on memory or the model's own confidence (`PRO-12`, `ACC-16/17`).
