# Muejam Studio — Commercial Brief, Unit Economics & Go-To-Market Playbook

> *“Drop raw footage. Publish in 10 minutes. Zero watermark, zero upload wait, and your client files stay yours.”*

| Document Field | Specification |
| :--- | :--- |
| **Document ID / Version** | `MJS-GTM-001` · **`v1.0.1`** (Investor-Ready Commercial Baseline — Reconciled with `SRS v1.2.2`) |
| **Companion Engineering Spec** | [SRS.md](SRS.md) (`MJS-SRS-001 v1.2.2` — Approved Baseline Freeze) |
| **Date** | 2026-12-17 |
| **Core Thesis** | Capture CapCut's paywall/privacy refugees and unify the 4 fragmented AI creator tools (editor + transcript cutter + clipper + captioner) into one honest, high-margin subscription. |
| **Verified Financial Profile** | **76.0% Gross Margin** (+12.9 pts vs. cloud rivals; 66.9% @ 100% burn) · **11.3× Base LTV:CAC** (4.4× Bear) · **Cash-Flow Positive M13 / Sustained M16** (`-$427k` peak trough) |

---

## Document Index

| § | Section | Decision Value |
| :-: | :--- | :--- |
| **1** | [Executive Project Brief (Product-First)](#1-executive-project-brief-product-first) | Value proposition · Pain killers · Target ICPs · Outcome-only messaging |
| **2** | [Market Size & Market Share Landscape](#2-market-size--market-share-landscape) | Verified 2025–2026 TAM/SAM/SOM · Audited rival scale · Structural opening |
| **3** | [Rival Study & Funnel Reverse Engineering](#3-rival-study--funnel-reverse-engineering) | Exact teardowns of CapCut, Veed.io, Descript, OpusClip & Submagic funnels |
| **4** | [Monetization Strategy & SRS-Aligned Launch Tiers](#4-monetization-strategy--srs-aligned-launch-tiers) | `P0` (M4) vs. `P1` (M6) tier unlocks · Credit-burn schedule · Anti-churn levers |
| **5** | [Verified Unit Economics & Profit Structure](#5-verified-unit-economics--profit-structure) | Rollover-adjusted COGS · Affiliate-loaded CAC · 2.5% conv stress test · Unified 24-mo P&L |
| **6** | [Marketing Strategy & Distribution Engine](#6-marketing-strategy--distribution-engine) | Phased channel ramp (M4–M24) · Mobile SEO capture · Gross vs. Net funnel math |
| **7** | [Pre-Code Selling Plan (First 30 Days Before Writing Code)](#7-pre-code-selling-plan-first-30-days-before-writing-code) | Stripe-safe Concierge Sprint + Founding Pass · Go/Pivot kill gates |

---

## 1. Executive Project Brief (Product-First)

### 1.1 The Pain Creators Actually Pay to Kill
Today, a solo YouTuber, podcaster, or short-form agency publishing 3–5 videos a week suffers from **four compounding frustrations**:
1. **Tool Fragmentation & Subscription Creep (`$80–$120/mo` stack):** Creators edit in CapCut (`$19.99/mo`) or Premiere (`$22.99/mo`), cut talking-head pauses in Descript (`$24–$35/mo`), generate Shorts in OpusClip (`$29/mo`), and add animated captions + B-roll in Submagic (`$39/mo`) — exporting, uploading, and re-downloading gigabytes across four workflows.
2. **Hostage Paywalls & Watermark Traps:** CapCut moved everyday basics (auto-captions, noise reduction, 4K/60fps) behind a `$19.99/mo` paywall mid-project; Veed, OpusClip, and Submagic stamp watermarks on free exports or cap clip lengths at 2–5 minutes.
3. **Upload Waiting & Structural NDA Privacy Risk:** Cloud-bound editors force creators to wait 10–30 minutes uploading raw 4K footage before making a single cut. Worse, sending unreleased client/product footage to third-party cloud servers creates a permanent compliance barrier for agencies and B2B editors under client NDAs — regardless of how any cloud vendor revises its Terms of Service.
4. **"Black-Box" AI That Breaks Craft:** Prompt-based AI clippers spit out flat, uneditable MP4s or sloppy jump-cuts that creators have to rebuild manually anyway.

### 1.2 The Product Promise (Never Selling Technology)
**Muejam Studio is one browser workspace where creators turn raw recordings into publish-ready YouTube videos and vertical Shorts in 10 minutes — with full timeline control, zero watermark on Free, zero upload wait, and raw client files that never leave the editor's computer unless explicitly synced.**

| What We NEVER Say to Customers (Tech Jargon) | What We Sell to Creators (Outcome & Relief) |
| :--- | :--- |
| *"WebGPU zero-copy `importExternalTexture` + WebCodecs"* | **"Open a 4 GB video in 1 second. Zero upload wait. Exports 6× faster than waiting on cloud servers."** |
| *"Cloudflare Code Mode in `@jitl/quickjs-ng` isolates"* | **"Type 'cut the dead air, add clean captions, and tighten the hook' — preview the exact timeline changes before accepting, undo in 1 click."** |
| *"OPFS local-first storage with `CORP` direct R2"* | **"Your client's raw footage stays strictly on your computer until you choose to share a review link. Structurally NDA-safe."** |
| *"Declarative JSON presets + `@muejam/sdk` scripts"* | **"One-Click Editing Recipes: save your channel's exact pacing, captions, and audio ducking — or apply your favorite creator's look via one link."** |

### 1.3 Target Customer Profiles (ICPs)

| Segment | Who They Are | Core Weekly Job-to-Be-Done | Willingness to Pay | Priority |
| :--- | :--- | :--- | :---: | :-: |
| **1. Consistent Solo Creators** | YouTubers, educators, founders, streamers (1k–250k subs) publishing 1–3 long-form + 5–15 Shorts/wk. | Cut 6 hours of repetitive editing down to 45 minutes without losing personal style or paying 4 tools. | **`$15–$29/mo`** | **Primary (M4)** |
| **2. Freelance Editors & Short-Form Agencies** | Solo editors & 2–10 person content agencies managing 3–15 client channels under NDAs. | Deliver repeatable branded client cuts 3× faster, keep raw files locally NDA-private, share clean timestamped review links. | **`$39–$79+/mo`** | **High-LTV Anchor (M6)** |
| **3. Growth & Product Marketers** | Startup/SaaS marketers making demos, launch clips, UGC ads, and LinkedIn/TikTok reels. | Ship 10 hook/caption ad variants in one afternoon without waiting on an agency. | **`$29–$79/mo`** | **Expansion (M6+)** |

---

## 2. Market Size & Market Share Landscape

### 2.1 Macro Market Sizing (Verified 2025–2026 Sources)
- **Creator Economy Backdrop:** Valued at **`$250B–$262B` (2025)** and projected at **`$313B–$387B` (2026)** (Goldman Sachs / Fortune Business Insights), with individual creators representing >55% of market activity.
- **TAM (Global AI Video & Editing Market):** Broader AI video market valued at **`$4.6B` (2025) → `$5.5B` (2026)** (>33% CAGR, Grand View Research), with specialized AI video editing & creation software spanning **`$0.95B–$3.67B` (2026)**.
- **SAM (English-Speaking Prosumer, Creator & Small-Agency Web Video Editing):** ~**12M** active weekly creators & short-form editors paying `$180–$480/yr` across 1–4 tools = **~$2.8B annual addressable spend**.
- **SOM (24-Month Obtainable Wedge):** **`14,316` paying subscribers** (`~0.12%` of SAM, `~290k–570k` active users) = **`$5.15M ARR`** by Month 24 — achievable via creator partnerships, shareable Recipes, switcher capture, and ramping utility SEO without mass paid-media spend.

### 2.2 Category Market Share & Verified Competitive Landscape

| Player | Primary Wedge | Verified Scale (2025–2026) | Pricing (Monthly / Annual) | Structural Vulnerability Muejam Exploits |
| :--- | :--- | :--- | :--- | :--- |
| **CapCut** (ByteDance) | Mass mobile/desktop social editor | Dominant social MAU share (100M+ MAU via TikTok) | Standard `$9.99/mo` · Pro `$19.99/mo` (`$179.99/yr`) | Aggressive mid-edit paywalls on previously free basics + recurring NDA/cloud privacy friction + geopolitical uncertainty. |
| **Adobe Premiere / DaVinci Resolve** | Pro broadcast & cinema NLEs | Pro desktop standard | Premiere `$22.99/mo` · Resolve Free / `$295` | Steep learning curve, heavy installs, slow manual rough-cuts; overkill for fast daily creator turnaround. |
| **Veed.io** | Broad browser editor + auto-subtitles | **~$45M–$50M ARR** (Sacra); **£31.1M (~$41.7M USD)** FY26 UK filing; **10M+ MAU** | Creator `$25` (`$12` yr) · Pro `$45` (`$22–$24` yr) · Studio `$79` (`$39` yr) | Cloud-render bottleneck (slow uploads, high free-user server COGS); hated 720p watermark on Free; clunky long timelines. |
| **Descript** | Podcast & talking-head text editor | Millions registered; strong B2B podcasters | Hobbyist `$24` (`$16` yr) · Creator `$35` (`$24` yr) · Business `$65` (`$50` yr) | Weak visual/motion editing vs. CapCut; rigid media-hour caps (`10–40 hr/mo`); sluggish sync on heavy timelines. |
| **OpusClip** | 1-click long-to-short AI clipper | Millions of sign-ups; rapid short-form growth | Starter `$15/mo` · Pro `$29/mo` (`$14.50/mo` yr) | Single-purpose black box; poor manual timeline polish; burns credits on unusable auto-cuts; 3-day free expiry. |
| **Submagic** | Short-form viral captions + B-roll | **`$8M ARR` bootstrapped** (~13 employees, 129% YoY, GetLatka) | Starter `$19` (`$12` yr, **max 2 min**) · Pro `$39` (`$23` yr, **max 5 min**) · Biz `$69` (`$41` yr, max 30 min) | Extreme duration caps (`2–5 min` on Starter/Pro); useless for YouTube long-form; forces creators to own a separate editor. |
| **Muejam Studio** | **All-in-One Fast Browser Studio + Co-Director** | Greenfield Wedge | Free (`$0`, **no watermark 1080p**) · Creator `$19` (`$15` yr) · Pro `$39` (`$29` yr) · Studio `$79` (`$59` yr) | **Consolidates 4 tools into 1 honest price; 0 upload wait; structurally NDA-private local files; inspectable & reusable AI edits.** |

---

## 3. Rival Study & Marketing Funnel Reverse Engineering

### 3.1 Funnel Anatomy Matrix (Exact Acquisition → Monetization Mechanics)

| Funnel Stage | **CapCut** | **Veed.io** | **Descript** | **OpusClip** | **Submagic** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Traffic Source (ToFU)** | Native TikTok "Try this template" button + App Store dominance + YouTube tutorials. | **Programmatic Utility SEO** (1,000+ single-purpose tool pages: `/tools/auto-subtitle-generator`). | Podcast/YouTube creator sponsorships + "Edit video like a doc" viral demos + B2B content. | Viral before/after TikTok/Reels ads + "Paste YouTube link" creator affiliates + comparison SEO. | Short-form influencer demos ("Hormozi captions in 30s") + aggressive **30% recurring affiliate payouts**. |
| **2. First-Touch Hook (Activation)** | Open template → drop clips → instant preview in <60s. | **Zero-login mini-tool**: upload video on SEO page, get auto-subtitles. | Paste podcast/Zoom recording → delete "ums" in text → instant magic moment. | Paste YouTube URL → wait 3 min → receive 10 scored clips. | Upload 60s clip → pick caption preset → watch animated emojis + zooms appear. |
| **3. Conversion Trigger (Paywall)** | **Sunk-cost export trap**: user edits 40 min, hits Export, discovers Pro caption/effect locked at `$19.99/mo`. | **Watermark + 720p gate** on export after editing finishes. | **1 media-hour wall** + 720p watermark + Underlord AI credit cap. | **60-credit monthly wall** + watermark + 3-day project deletion timer. | **3-video trial wall** + watermark + strict 2-min duration limit. |
| **4. Viral / Organic Loop** | TikTok template attribution tag + default CapCut outro card. | Prominent `VEED.IO` corner watermark on millions of free clips. | **Collaborative workspace links** (editor invites client/host → new B2B team sign-ups). | Clip styling + creator affiliate links in YouTube descriptions. | Distinct viral caption look + affiliate tutorials on TikTok/IG. |
| **5. Retention & Expansion** | Mobile↔Desktop sync + template habit (high casual churn, huge volume). | Annual 50% discount push (`$25 → $12/mo`) + team Brand Kits. | **B2B seat expansion** (agencies pay on corporate cards → 3–4% churn vs 7% solo). | Annual 50% discount (`$29 → $14.50/mo`) + Pro brand templates. | Monthly posting habit + Storyblocks bundle + agency Business tier. |
| **6. Fatal Weakness We Attack** | Paywall rage + cloud NDA/privacy risk. | Slow uploads + hated watermark + weak complex timeline. | Weak CapCut-style visuals + media-hour anxiety. | Can't edit full videos; wasted credits on bad cuts. | 2–5 min cap; single-trick tool priced like a suite. |

### 3.2 Three Actionable Lessons Applied to Muejam
1. **Functional Micro-Tools Win High-Intent Search — But Require 6–12 Months & Mobile Capture:** Veed proved utility pages beat blog posts 10×, and our local-first engine beats Veed's 5-minute upload wait at `$0.00` GPU cost. However, new domains take 6–12 months to outrank DR 80+ incumbents AND >50% of tool searchers arrive on mobile. Therefore, **M4–M9 growth relies on Creator Partners, Shareable Recipes & Switcher Capture** while SEO ramps for M12+, and every mobile visitor gets a **1-click "Email Myself This Desktop Tool + Free Recipe" capture flow** instead of bouncing.
2. **30% Recurring Affiliates Work — Only When Priced Honestly Into CAC:** Submagic hit `$8M ARR` bootstrapped with ~13 people on 30% recurring creator affiliates. Rather than hiding that payout, we explicitly model the full **`$85` Year-1 affiliate payout** (`30% × $29.99 × 9.43 active mo`) inside our `$45.00` blended CAC.
3. **Team Review Links Solve Prosumer Churn:** Solo churn averages 5%–8%/mo; landing 15%–25% of revenue on Agency Workspaces (`P1`, M6) with Brand Kits and Timestamped Review Links lowers blended churn toward `<= 4.5%/mo`.

---

## 4. Monetization Strategy & SRS-Aligned Launch Tiers

### 4.1 Pricing Philosophy & Exact `P0` (M4) → `P1` (M6) → `P2` (M8+) Feature Alignment
Every tier bullet below is strictly synchronized with `SRS v1.2.2` (`MJS-SRS-001`) so **zero deferred `P1`/`P2` features are promised at M4 `P0` launch**:

| Plan | Monthly | Annual (~25% Off) | Included at **M4 `P0` Launch** (100% Built in Weeks 1–12) | Automatic **`P1` (M6) & `P2` (M8+)** Upgrades Included |
| :--- | :---: | :---: | :--- | :--- |
| **Free** | **`$0`** | **`$0`** | Full timeline · **Clean 1080p export (ZERO watermark)** · 100% local private editing · 30 min/mo local transcript cutting & silence removal · **5 AI Co-Director runs/mo** (fast low-cost Haiku/Flash-class routing) · **1-click apply public JSON Recipes** (`muejam.com/r/<slug>`). | 14-day reverse trial of `P1` Reframe/Director on sign-up; public `P2` community plugins. |
| **Creator** | **`$19/mo`** | **`$15/mo`** (`$180/yr`) | **Unlimited** local transcript cutting & silence removal · **250 AI Credits/mo** (see §4.2 exact credit schedule: ~40–60 AI rough-cut passes OR ~20 min AI voiceover + stock B-roll) · **4K local export** · **3 Brand Kits & custom saved JSON Recipes** (`P0`) · 50 GB private cloud sync. | `P1` (M6): Verbatim filler removal (`"um"`/`"uh"`), curved WSOLA speed ramps, `COLRv1` emoji, Scripting Tab, `.otio` export. |
| **Pro** | **`$39/mo`** | **`$29/mo`** (`$348/yr`) | Everything in Creator + **750 AI Credits/mo** · Priority frontier Co-Director reasoning · Unlimited Brand Kits · 250 GB private cloud sync · **Early Access to `P1` M6 unlocks locked at launch rate**. | `P1` (M6): **Auto-Reframe (`16:9→9:16`)**, **Viral Highlight Clipper**, **20 Cloud 4K Headless Exports/mo**, **Script-to-Timeline Director** · `P2` (M8+): YouTube retention leak insights. |
| **Studio / Agency** *(Full Launch M6; Pilot M4–M5)* | **`$79/mo`** *(3 seats)* | **`$59/mo`** (`$708/yr`) | **M4–M5:** Sold as Founder-Led Agency Pilot (`1,800` credits + 1 TB sync + custom Client Recipes + NDA zero-data-retention guarantee). | `P1` (M6): **3 RBAC Team Seats** (`+$22/seat`), **Shared Client Workspaces & Timestamped Review Links** · `P2` (M8+): Headless Batch Variant Runner. |

### 4.2 Transparent Credit-Burn Schedule (`$0.010` Max Wholesale COGS Cap / Credit)
To prevent generative-video COGS blowups, credits map directly to wholesale API cost (capped at **`$0.010/credit` wholesale**). Add-on top-up packs (**`$12 / 200 credits` = `$0.06/credit` retail**) are **restricted strictly to active paid subscribers** so Free users cannot purchase `$12` packs to bypass the `$19/mo` Creator subscription:

| AI Action | Credit Cost | Est. Wholesale COGS | Notes |
| :--- | :---: | :---: | :--- |
| **Local Transcript Cut / Silence Removal / Local 4K Export** | **0 credits** | `$0.000` | Runs 100% locally on creator hardware (zero server burn). |
| **1 AI Co-Director Timeline Edit Pass** (Claude Sonnet 5.5 cached, Code Mode) | **2 credits** | `$0.014–$0.018` | Code Mode keeps prompt overhead $\le 1\text{k}$ tokens. |
| **1 Minute AI Voiceover Narration** (ElevenLabs TTS) + Stock B-Roll Search | **10 credits** | `$0.06–$0.09` | 250 Creator credits cover **~20–25 min voiceover + stock B-roll**. |
| **1× 5-Second Generative AI Video B-Roll Clip** (Kling/Veo/Runway API) | **40 credits** | `$0.35–$0.40` | Explicitly priced so generative video never erodes gross margin. |

### 4.3 Conversion & Anti-Churn Mechanics
- **14-Day Pro Reverse Trial (Solves Generous-Free Conversion Drag):** Every new sign-up gets 14 days of Creator/Pro AI velocity automatically, reverting cleanly to zero-watermark manual Free afterward — lifting conversion from ~2.5% toward 4.5% without hostile watermarks.
- **Default-Annual Checkout (`40%` Annual Share):** `$15/mo billed annually` (`$180/yr` — identical to CapCut Pro's `$179.99/yr` while consolidating 4 tools).
- **`$5/mo` Archive Pause Mode:** Recovers ~25% of seasonal prosumer cancellations while keeping Brand Kits, Recipes, and cloud projects intact.
- **2× Credit Rollover (Active Subscribers Only):** Eliminates "use-it-or-lose-it" resentment; **explicitly modeled below at `68%` realized credit burn** (instead of naive 55%) so rollover cost is 100% baked into unit economics.

---

## 5. Verified Unit Economics & Profit Structure

All figures below are verified via Python simulation using **published 2026 infrastructure rates** (Cloudflare R2 `$0.015/GB-mo` & `$0` egress; Claude Sonnet 5.5 `$2.00/$10.00 MTok` with `$0.10–$0.20` cache reads; ElevenLabs `$0.06–$0.09/min`; Stripe `2.9% + $0.30/tx` weighted 60% monthly / 40% annual; **1.0% refund/chargeback allowance**).

### 5.1 Structural Gross Margin Moat (Rollover-Adjusted `68%` Burn + Full Stripe & Refunds)
Because playback, scrubbing, local ASR, and local 1080p/4K export run on the user's device — and Free's 5 trial AI runs route through fast low-cost models (Haiku/Flash-class, ~`$0.01/run`, ~25% Free MAU AI usage) — **Muejam's free-tier COGS is `$0.035/MAU`**, roughly **11× lower** than cloud-rendered rivals (`~$0.40/active free user`).

| Tier (Mix % · Eff. Price @ 40% Annual) | Direct COGS (`68%` Rollover Util.) | Allocated Free Subsidy (`20:1`) | Stripe Processing | 1.0% Refund Reserve | **Total COGS / Paid** | **Gross Profit** | **Expected GM %** | **100% Burn Floor GM %** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Creator** (`58%` · `$17.40`) | `$2.00` | `$0.70` | `$0.69` | `$0.17` | **`$3.57`** | **`$13.83`** | **79.5%** | 73.7% |
| **Pro** (`32%` · `$35.00`) | `$6.45` | `$0.70` | `$1.21` | `$0.35` | **`$8.71`** | **`$26.30`** | **75.1%** | 63.6% |
| **Studio** (`10%` · `$71.00`) | `$16.04` | `$0.70` | `$2.25` | `$0.71` | **`$19.70`** | **`$51.30`** | **72.3%** | 60.3% |
| **Add-On Packs** (`+$1.60` ARPU, 100% burn) | `$0.27` | — | `$0.09` | `$0.02` | **`$0.37`** | **`$1.23`** | **76.9%** | 76.9% |
| **MUEJAM BLENDED (`$29.99` ARPU)** | **`$5.09`** | **`$0.70`** | **`$1.10`** | **`$0.30`** | **`$7.19`** | **`$22.80`** | **76.0%** | **66.9%** |
| *Muejam Stress: 2.5% Conv (`40:1` Free)* | *`$5.09`* | *`$1.40`* | *`$1.10`* | *`$0.30`* | *`$7.89`* | *`$22.10`* | ***73.7%*** | *64.6%* |
| *Cloud-Bound Rival Benchmark (`$29.99`)* | *`$6.85`* | *`$2.80`* | *`$1.10`* | *`$0.30`* | *`$11.05`* | *`$18.94`* | *63.2%* | *~46%* |

*Note on Direct COGS & 100% Burn Floor:* Direct COGS blends AI credits (`68%` rollover-adjusted utilization in Base; `100%` in Burn Floor), Cloud 4K Headless renders (Pro/Studio), and R2 sync storage — all scaling upward together in the `100% Burn Floor` column.

> **Investor Takeaway:** Even after pricing in `2×` credit rollover (`68%` burn), Stripe fees on add-ons, and a `1%` refund reserve, Muejam earns **`+$3.86` more gross profit per subscriber/mo (+12.9 percentage points GM)** than cloud-rendered rivals — and stays **73.7% GM** even if generous Free converts at only `2.5%` (40:1 Free:Paid) and **66.9% GM** if every subscriber burns 100% of credits!

### 5.2 LTV, CAC & Payback Sensitivity Matrix (Including `2.5%` Conversion Stress Test)
Our **`$45.00` Base Blended CAC** explicitly loads the full **`$85`** 12-month 30% recurring creator affiliate commission (`30% × $29.99 × 9.43 active mo = $84.88`) into the weighted channel average (see §6.2).

| Scenario | Monthly Churn | Avg. Life | Contrib. Margin | **LTV** | Blended **CAC** | **LTV : CAC** | **Payback** | Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Bear Case** (High solo churn, paid heavy, 2.5% conv) | `6.5%` | `15.4 mo` | `$22.10` | **`$339.96`** | `$78.00` | **4.4×** | **3.53 mo** | Solidly viable even under harsh stress |
| **Base — 2.5% Conv Stress** (`40:1` Free ratio) | `4.5%` | `22.2 mo` | `$22.10` | **`$491.06`** | `$45.00` | **10.9×** | **2.04 mo** | Generous Free barely dents unit economics |
| **Base Case** (Reverse trial 4.8% conv + 40% annual) | `4.5%` | `22.2 mo` | `$22.80` | **`$506.61`** | `$45.00` | **11.3×** | **1.97 mo** | Elite capital-efficient SaaS |
| **Bull Case** (Viral Recipes + Agency seats) | `3.2%` | `31.3 mo` | `$22.80` | **`$712.43`** | `$30.00` | **23.7×** | **1.32 mo** | Compounding PLG cash engine |

### 5.3 Unified Break-Even Analysis & 24-Month Operating P&L (Exact `$45.00` CAC · Unified OpEx)
Fixed OpEx is identical across Break-Even and the 24-month P&L (`$36k` M1–M6 Lean Seed 4-person → `$58k` M7–M14 Post-PMF 6-person → `$95k` M15–M24 Scale 10-person). Below separates **Zero-Growth Fixed-OpEx Break-Even** from **Steady-State Break-Even** (which includes monthly replacement CAC `4.5% × N × $45` to keep active subscribers flat):

| Stage (Fixed OpEx) | Zero-Growth Fixed-OpEx Break-Even | Steady-State Break-Even (Incl. Replacement CAC) |
| :--- | :--- | :--- |
| **Lean Seed** (4 people, `$36k/mo`) | **`1,579` subs** (`$47.4k` MRR) | **`1,733` subs** (`$52.0k` MRR) |
| **Post-PMF** (6 people, `$58k/mo`) | **`2,544` subs** (`$76.3k` MRR) | **`2,792` subs** (`$83.7k` MRR) |
| **Scale** (10 people, `$95k/mo`) | **`4,167` subs** (`$125.0k` MRR) | **`4,573` subs** (`$137.2k` MRR) |

| Milestone (Aligned to SRS Calendar) | Gross Adds | Active Paid | MRR | ARR | Gross Profit (`76.0%`) | Fixed OpEx | Var. Growth (`$45` CAC) | **Monthly EBITDA** | **Cumulative Cash** |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **M03** (`P0` Build + Pre-Sale) | `0` | `0` | `$0` | `$0` | `$0` | `$36,000` | `$2,000` | `-$38,000` | `-$114,000` |
| **M06** (`P1` Ship: Reframe/Cloud/Teams) | `280` | `636` | `$19,074` | `$228,892` | `$14,501` | `$36,000` | `$12,600` | `-$34,099` | `-$225,051` |
| **M09** (`P2` Ship + SEO Ramp) | `520` | `1,841` | `$55,204` | `$662,444` | `$41,969` | `$58,000` | `$23,400` | `-$39,431` | `-$363,338` |
| **M12** (Year 1 Exit · **Peak Trough**) | `750` | `3,559` | `$106,734` | **`$1,280,808`** | `$81,145` | `$58,000` | `$33,750` | `-$10,605` | **`-$426,942`** |
| **M13** (**1st Cash-Flow Positive Mo.**) | `830` | `4,229` | `$126,823` | `$1,521,872` | `$96,417` | `$58,000` | `$37,350` | **`+$1,067`** | `-$425,874` |
| **M15** (Scale Hiring Step `+$37k` OpEx)* | `990` | `5,716` | `$171,418` | **`$2,057,020`** | `$130,321` | `$95,000` | `$44,550` | `-$9,229` | `-$421,226` |
| **M16** (**Sustained Cash-Flow Positive**) | `1,070` | `6,529` | `$195,794` | `$2,349,526` | `$148,853` | `$95,000` | `$48,150` | **`+$5,703`** | `-$415,523` |
| **M18** (Agency Seat Expansion) | `1,230` | `8,283` | `$248,393` | **`$2,980,717`** | `$188,842` | `$95,000` | `$55,350` | **`+$38,492`** | `-$355,407` |
| **M24** (Year 2 Scale) | `1,650` | **`14,316`** | **`$429,322`** | **`$5,151,868`** | **`$326,394`** | `$95,000` | `$74,250` | **`+$157,144`** *(36.6%)* | **`+$278,115`** |

*\*Model Notes: (1) M14 generates `+$13,877` EBITDA before Fixed OpEx steps from `$58k` to `$95k` in M15 for the 10-person Scale team, causing a single-month `-$9.2k` dip before permanently turning positive from M16 onward. (2) Early-mix & ramp disclosure: M4–M5 realized ARPU will track closer to `$20–$23` prior to M6 `P1` Pro/Studio unlocks, and M4–M9 loaded CAC leans toward `$52–$58` while SEO ramps (partially offset on monthly cash flow because 30% affiliate payouts disburse monthly over 12 months rather than upfront on Day 1); because M4–M6 active counts are small, neither alters the `$750k–$1.0M` seed buffer. (3) Modeling MRR as monthly cash is conservative (40% annual plans provide upfront working-capital float); EBITDA is pre-corporate-income-tax.*

---

## 6. Marketing Strategy & Distribution Engine

### 6.1 Positioning Strategy: Sell the Relief, Never the Engine
- **Category Frame:** *"The 10-Minute Creator Studio — CapCut's speed, Descript's text editing, and an AI editor that respects your timeline."*
- **Core Headline Hook:** *"Stop paying 4 apps — and stop uploading client footage to edit a video."*

### 6.2 Four Phased Acquisition Engines (Fully Loaded `$45.00` Blended CAC)
Channel mix deliberately reflects real SEO ramp timing: **M4–M9** leans on Creator Partners, Shareable Recipes, and Switcher Capture while **M10–M24** unlocks compounding Programmatic Micro-Tool SEO:

| Engine | Exact Mechanism (SRS-Synced) | Ramp Timing | Steady-State Share | Fully-Loaded Channel CAC |
| :--- | :--- | :---: | :---: | :---: |
| **1. Shareable Editing Recipes (Viral PLG)** | `P0` Day-1 JSON Recipe links (`muejam.com/r/alex-shorts`) save pacing, caption look, ducking & silence params. Creators put Recipe links in YouTube descriptions instead of fighting ugly watermarks. | **M4 (Day 1)** | **30%** | **`$12`** |
| **2. Zero-Upload Free Micro-Tools (SEO + Mobile Capture)** | **M4 (`P0`):** `/tools/remove-video-silence`, `/tools/free-auto-captions-no-watermark`, `/tools/trim-4k-video-no-upload`. **M6 (`P1`):** `/tools/video-to-shorts-reframe`, `/tools/podcast-filler-remover`. Mobile searchers (>50% of traffic) hit a 1-click *"Email Myself This Instant Desktop Tool"* capture page instead of bouncing. | M4 launch; **M10–M24 SEO scale** | **25%** | **`$22`** |
| **3. Mid-Tier Creator Partners (30% Recurring, 12 Mo.)** | 100 YouTube/TikTok editing educators & agency owners (15k–250k subs) publishing timed before/after workflow demos + co-branded Recipe packs. **Full 12-mo recurring payout (`30% × $29.99 × 9.43 active mo = $84.88`) explicitly charged to CAC.** | **M4 (Day 1)** | **25%** | **`$85`** *(fully loaded)* |
| **4. CapCut Switcher & Agency Capture** | High-intent comparison hubs (`/vs/capcut-pro`, `/vs/descript`, `/vs/veed`, `/for/video-agencies`) + Reddit/YouTube community answers linking directly to an instant zero-login browser sandbox. | **M4 (Day 1)** | **20%** | **`$52`** |
| **Blended Acquisition Cost (+ `$4.25` Tracking/Creative Overhead)** | `0.30($12) + 0.25($22) + 0.25($85) + 0.20($52) + $4.25` | **M4–M24** | **100%** | **`$45.00` Exact** |

### 6.3 Month-12 Conversion Funnel Math (Explicit Gross vs. Net Accounting)
- **Desktop-Effective Monthly Visitors** (after mobile email-capture follow-up): **`165,000`**
- **Visitor → Activated Free Editor (`10.0%` zero-login drop + account save):** **`16,500`** new activated free creators/mo
- **Free → Paid Conversion (`4.55%` within 30 days via 14-day reverse trial):** **`750` GROSS new paid subscribers/mo**
- **Less Monthly Churn (`4.5%` on M11 active base of `2,941` = `~132` churned/mo):** **`~618` NET new paid subscribers/mo** (ending M12 at `3,559` active paid subscribers / `$1.28M ARR`).

---

## 7. Pre-Code Selling Plan (How to Sell Muejam on Paper in 30 Days)

Before writing a single line of production Rust or WebGPU code, validate willingness-to-pay through **four hard Go/No-Go gates** costing `< $2,000` — structured for **100% Stripe fulfillment compliance**:

| Week | Action (Zero Product Code) | What You Show / Deliver to the Customer | Hard Go / Pivot Gate |
| :---: | :--- | :--- | :--- |
| **Wk 1** | **Switcher & Agency Discovery (30 Interviews)** | Walk 15 solo YouTubers + 15 short-form agency editors through a 90-second clickable prototype: (1) 1-sec local 4K open + clean no-watermark export, (2) 1-prompt rough-cut with visual timeline diff, (3) 1-click public Recipe link. | **$\ge 65\%$** commit they would cancel $\ge 1$ existing `$19–$39/mo` tool once shipped. |
| **Wk 2** | **Outcome-Only Landing Page + Smoke Tests** | Launch `muejam.com` selling **outcomes only** (zero tech words) + 3 creatives testing CapCut paywall relief, NDA privacy, and "Replace 4 Tools" (`$600` test budget + organic Reddit/X/YouTube). | **$\ge 12\%$** visitor-to-waitlist conversion; clear winning hook (`CTR >= 2.5%`). |
| **Wk 3** | **Stripe-Compliant Concierge Sprint + Founding Pass** | Sell **Batch 1 (capped at 25 slots)** + Batch 2 waitlist of **"Done-With-You Rough-Cut Sprint + Founding Creator Year-1 Annual Pass" at `$99`** (price-locked `$99/yr` thereafter; normally `$180/yr`) + **10 Agency Pilot Sprints at `$299`**. Payment buys immediate concierge service delivery (with Year-1 software access bundled as a founding bonus), avoiding Stripe's 12-week pre-order reserve risk. | **$\ge 40$ paid customers (`$4,000+` cash collected)** across Batches 1–2 before writing line #1 of code. |
| **Wks 4–5** | **Rolling Concierge Rough-Cut Delivery (Capped Batches)** | Deliver Batch 1 (20–25 Founding customers) across a realistic **2-week rolling turnaround window** (~2 edits/day, Batch 2 in Wks 6–7): turn real raw footage into 10-minute rough cuts + Shorts + saved Brand Recipes, recording exact revision friction & caption craft expectations. | Locks real `P0` MVP acceptance tests & agent prompts without missing Founding customer SLAs. |

> **Bottom Line for Investors & Co-Founders:** If 40+ strangers pay `$99–$299` upfront on a landing page and a 90-second demo — backed by a **76.0% rollover-adjusted gross margin** (+12.9 pts over cloud rivals), **11.3× Base LTV:CAC** (with 30% recurring affiliate payouts fully loaded into `$45` CAC), and a **frozen ISO 29148 engineering SRS (`v1.2.2`)** — Muejam Studio is validated on paper before engineering Day 1.
