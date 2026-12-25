# Muejam Studio — Visual, OKLCH & Interaction Style Guide

Design contract for `packages/ui` (`T-030`), `apps/web` (`T-030..T-032`), and deterministic `crates/muejam-text` caption presets (`T-009`), implementing `REQ-INT-01` and `REQ-MED-05`.

> **Canonical default (2026-12-25, T-057):** The Next.js frontend uses the **Cairo Print** design system in `apps/web/src/components/ui/**` and Tailwind 4 tokens in `apps/web/src/styles/tokens.css` (`docs/design/DESIGN.md`): flat paper/ink/iris/Cairo blue/oxblood/night palette, self-hosted Alexandria (Arabic + Latin) + JetBrains Mono, Base UI-backed/CSP-safe primitives, RTL logical properties, 44px targets, 2px focus rings and scoped `[data-surface="studio"][data-theme="dark"]` Studio tokens. The legacy `packages/ui` / `@muejam/ui` / Instrument-font Vite guidance below is historical and removed by T-072; do not import it into new Next code. Video stages keep the dark `#111113` backdrop.


---

## 1. Design Philosophy: Neo-Cairo Paper / Iris (default) & optional Calm Tactile Darkroom

> Default scope: warm paper `#f6f0e6`, ink `#1b1714`, iris `#4300DB` for actions/focus, cobalt `#1F408A` for editorial accents on paper only, Instrument Serif/Sans + JetBrains Mono. Darkroom remains under `[data-theme="dark"]`.
1. **The Footage Is Hero:** Studio chrome stays matte, low-saturation charcoal/obsidian (`OKLCH` neutral ramp) so skin tones, color grades, and 10-bit video previews read accurately without neon UI color cast.
2. **Warm Editorial Craft (Not Generic AI Purple):** Muejam's signature accents pair **Terracotta Clay** (playhead, active AI diff, cuts), **Steel Cobalt** (selection, links, cloud status), and **Studio Sage** (verified pass, audio waveforms, ready status) — matching our documentation & brand identity.
3. **Zero Layout Clutter:** 4 fixed workspace zones only — Left Bin (Media / Transcript / Recipes), Center WebGPU Viewport (16:9 / 9:16), Right Context Inspector / Co-Director Diff Drawer, Bottom Canvas Timeline. Never float modal toolbars over video.

---

## 2. Canonical OKLCH Color System (CSS Custom Properties)

OKLCH guarantees perceptually uniform contrast across darkroom studio panels and clean light-mode marketing/auth pages (`REQ-INT-01`):

| Token | Studio Darkroom (`dark`, `/studio/*`) | Editorial Light (`light`, `/auth`, Recipes, Docs) | Role |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `oklch(0.155 0.006 75)` | `oklch(0.975 0.008 90)` | App shell & timeline trough |
| `--bg-surface` | `oklch(0.195 0.007 75)` | `oklch(0.995 0.003 90)` | Bins, Inspector & cards |
| `--bg-elevated` | `oklch(0.240 0.008 75)` | `oklch(0.955 0.010 85)` | Hover states, popovers, pills |
| `--border-hair` | `oklch(0.290 0.008 75)` | `oklch(0.880 0.012 85)` | `1px` crisp panel dividers |
| `--text-primary` | `oklch(0.950 0.006 90)` | `oklch(0.170 0.008 80)` | Primary labels & transcript words |
| `--text-muted` | `oklch(0.680 0.010 80)` | `oklch(0.490 0.012 80)` | Secondary metadata & SMPTE |
| `--accent-clay` | `oklch(0.630 0.155 38)` | `oklch(0.540 0.155 38)` | Playhead needle, razor cut, AI diff |
| `--accent-cobalt` | `oklch(0.640 0.105 230)` | `oklch(0.420 0.095 230)` | Active clip outline, links, focus ring |
| `--accent-sage` | `oklch(0.670 0.115 155)` | `oklch(0.460 0.100 155)` | Audio stems, safe-to-export badge |
| `--status-warn` | `oklch(0.740 0.145 75)` | `oklch(0.560 0.145 75)` | Peak clipping (`> -1 dBTP`), proxy gen |
| `--status-danger` | `oklch(0.610 0.185 25)` | `oklch(0.470 0.165 25)` | Hard error, destructive delete, leak flag |

> **WCAG 2.1 AA Rule:** Minimum contrast `4.5:1` for body/controls and `3:1` for graphical timeline tracks; always pair color with shape/label (never color-only state). Focus rings use `2px solid var(--accent-cobalt)` with `2px` offset.

---

## 3. Typography & Deterministic Caption Presets

### UI Typography
- **Interface Sans:** `"Inter Variable", system-ui, sans-serif` (tabular numbers enabled on inspector numeric fields).
- **Timecode / Code Mode Monospace:** `"JetBrains Mono", ui-monospace, monospace` with `font-variant-numeric: tabular-nums` so timecodes (`00:01:14:22`) and Flicks never jitter horizontally during 60fps playback.
- **Editorial Brand Accent:** `"Georgia", serif` italic strictly for hero quotes / creator showcase cards (zero serif inside timeline UI controls).

### Cross-OS HarfRust/MSDF Caption Rules (`crates/muejam-text`, `REQ-MED-05`)
- **Zero OS System Fonts:** Every caption preset embeds open-licensed bundled font files (`Inter-Bold`, `PlusJakartaSans-ExtraBold`, `BebasNeue-Regular`, `JetBrainsMono-Bold` fetched lazily & cached in OPFS, `P2` adds Arabic `IBM Plex Sans Arabic`).
- **Mandatory Contrast & Safe Zones:** Captions enforce either an MSDF outline (`>= 2.5px` dark stroke at 1080p) or rounded pill backing (`rgba(14,14,13,0.78)`) and clamp within platform-safe margins (vertical `9:16`: top `12%`, bottom `22%`, sides `8%`).

---

## 4. 60fps Canvas Timeline & Micro-Interaction Contract

| Surface / Pattern | Strict Rule |
| :--- | :--- |
| **Track Visual Hierarchy** | `main` magnetic track uses taller `48px` strip with subtle clip filmstrip + inline peak strip; `overlay` tracks (`36px`); `audio` stems (`32px`, Sage waveform); `caption` strip (`28px` pill blocks). |
| **Playhead Rendering** | Drawn exclusively in the `<canvas>` layer driven by `requestAnimationFrame` reading the SAB `Atomics` sample clock — **0 React state updates/s**. |
| **Visual Timeline Diff (`REQ-AGT-03`)** | Pending AI Code Mode `DeltaBundle` renders inline as dashed ghost blocks: **Sage (`+`)** for inserts, **Muted Strikethrough / Clay (`-`)** for deletions/cuts, with a single `[Apply · O(1) Undo]` / `[Discard]` bar plus explicit estimated credit cost before `GenerateIntent` spend. |
| **Motion Cadence** | UI drawers transition in `150ms cubic-bezier(0.2, 0.8, 0.2, 1)`; Canvas timeline scrub/snap uses zero easing lag (instant 1:1 pointer tracking). Respect `prefers-reduced-motion: reduce`. |

---

## 5. TypeScript / Rust Code Style Summary (Clean & Minimalist)
- **Naming:** `camelCase` vars/fns in TS, `PascalCase` types/components, `kebab-case` file names (`timeline-canvas.tsx`, `quickjs-host.ts`); Rust follows idiomatic `snake_case` modules/fns and `PascalCase` structs/enums.
- **Explicit Domain Suffixes:** Name duration variables cleanly with units (`startFlicks`, `durationMs`, `widthPx`, `ratioNorm`) so `studio`'s ms/sec & `px/%` unit bugs can never recur.
- **Comments:** Explain *why* (hardware DPB limits, `BLINK`/`Safari` quirks, math invariants), never *what*. Preserve zero dead code or `console.log` calls in production paths.
