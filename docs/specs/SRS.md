# Muejam Studio — Software Requirements Specification (SRS)

> *“Time is exact, video is zero-copy, and edits compile to reversible code.”*

| Field | Specification |
| :--- | :--- |
| **Document ID / Version** | `MJS-SRS-001` · **`v1.2.2`** (Approved Baseline Freeze) |
| **Standard** | ISO/IEC/IEEE 29148:2018 (Clause 5 & Clause 9.6) |
| **Date** | 2026-12-17 |
| **Scope & Positioning** | Greenfield, Local-First, Agent-Native Web Video Studio (English/Global P0; RTL/i18n Seam P2) |
| **Audited Baselines** | `youssef1892004/studio` (`main`, 225,766 LOC) · `OpenCut-app/OpenCut` (`e6680107`, 7,918 LOC) + `opencut-classic` v0.3.0 |

---

## Document Index

| § | Section | Key Artifacts & IDs |
| :-: | :--- | :--- |
| **1** | [Introduction, Scope & Delivery Tiers](#1-introduction-scope--delivery-tiers) | Normative rules · `P0` / `P1` / `P2` triage · Core terms |
| **2** | [Forensic Audit Baseline](#2-forensic-audit-baseline) | Quantitative repo comparison · Retained patterns · Eliminated defects |
| **3** | [Core Architecture & Mathematical Specification](#3-core-architecture--mathematical-specification) | `Eq. 1–7` (Flicks, Spatial Matrix, Ripple, Audio DSP, $L_1$ Reframe, Retention Decay) · Threading & Media Pipeline · Code Mode & Verifier |
| **4** | [Specific Requirements (ISO 29148 Clause 9.6)](#4-specific-requirements-iso-29148-clause-96) | `REQ-INT-01..06` · `REQ-TIM-01..07` · `REQ-MED-01..08` · `REQ-AGT-01..06` · `REQ-SEM-01..04` · `REQ-EXT-01..03` · `REQ-PUB-01..03` · `REQ-PERF-01..08` · `REQ-DATA-01..05` · `REQ-SEC-01..08` |
| **5** | [Modular Repository Structure & Full Dev Stack](#5-modular-repository-structure--full-dev-stack) | Monorepo layout · Acyclic import rules · Pinned runtime, frontend, Rust, AI & cloud stack |
| **6** | [Architectural Decision Records](#6-architectural-decision-records) | `ADR-01` through `ADR-08` |
| **7** | [Verification Matrix, Risks & Phased Roadmap](#7-verification-matrix-risks--phased-roadmap) | CI Proof Gates · Codec/Platform Fallback Matrix · 3-Tier Delivery Schedule |
| **8** | [References](#8-references) | Verified primary standards, papers, benchmarks, and audited repositories |

---

## 1. Introduction, Scope & Delivery Tiers

### 1.1 Purpose & Normative Language
This SRS defines the functional, mathematical, architectural, performance, data, security, and verification requirements for **Muejam Studio**, a browser-native video editor combining CapCut-class interactive editing with programmable agent workflows. Per ISO/IEC/IEEE 29148:2018, **`shall`** denotes a mandatory verifiable requirement, **`should`** a target design goal, and **`will`** a statement of fact or external constraint.

### 1.2 Phased Scope & Priority Triage
To avoid schedule blowup and over-engineering, requirements are strictly partitioned across three release tiers:

| Tier | Scope | Timeline |
| :---: | :--- | :---: |
| **`P0`** | **MVP Core (M1–M3, Launches M4):** Rust/WASM timeline kernel (Flicks, immutable snapshots, dirty-track flat interval index, magnetic-sequence ripple + content-locked anchors) · Separate lazy WASM caption module (`crates/muejam-text` $\le 500\text{ KB}$ gz: HarfRust + Swash/MSDF + RGBA bitmap emoji atlas) · OPFS WAL + throttled short-GOP proxy ingest · Media Worker (Mediabunny + WebCodecs + WebGPU + optional HDR tone-map toggle + `JFA+1` + rolling-chunk audio ducking) + Main-thread `AudioContext`/`AudioWorklet` via stereo SAB ring · Constant clip speed (`P1` curved WSOLA ramps) · Thin React UI (0 root re-renders/s) · Code Mode (`@muejam/sdk` + `ts-blank-space` + patched `@jitl/quickjs-ng-wasmfile-*` + pure `GenerateIntent` + Visual Diff) · Lightweight public JSON Recipe preset links (`muejam.com/r/<slug>`) & Brand Kits · Isolated-worker Parakeet TDT 0.6B ASR text rough-cut · Stage 1 Deterministic Hard Verifier · Edge Auth, Hard-Nav Route-Scoped COOP/COEP (`no-cache`), Direct R2 `CORP`, Tenant-Scoped Assets & Atomic `PL/pgSQL` Wallet/Stripe Ledger. | Weeks 1–12 (M1–M3) |
| **`P1`** | **Agent Craft, Cloud & Teams (Ships M6):** Stage 2 Multimodal Perceptual Critic · Prompt/Script-to-Timeline Director · Rate-normalized $L_1$+DP Auto-Reframe · Cloud Headless Render Farm (Rust `wgpu` + NVENC, matched-backend pre-encode RGBA $\text{SSIM} \ge 0.995$) · Shared Team Workspaces (RBAC `workspace_members` seats) & Timestamped Client Review Links (`review_links`) · Curved WSOLA speed ramps & `COLRv1` vector emoji · In-Editor TypeScript Scripting Tab · OpenTimelineIO (`.otio`) interchange · Optional CrisperWhisper verbatim filler pass. | Weeks 13–20 (M4–M5) |
| **`P2`** | **Ecosystem & Closed Loop (Ships M8+):** Third-Party Plugin Sandbox (static Naga/Tint WGSL verification) · Headless Batch CLI · YouTube Direct Publish & Excess-Decay Retention Loop (`audienceWatchRatio` + CSV import for TikTok/Reels) · Arabic/MENA RTL UI (`unicode-bidi` + HarfRust) & Paymob billing adapter. | Weeks 21+ (M6+) |

**Explicit Non-Goals:** Zero migration or backward compatibility with Hasura GraphQL, `Voice_Studio_projects.blocks_json`, legacy Wasabi proxies, or `ffmpeg.wasm`. No native desktop (GPUI/Electron) or mobile app binaries in v1.x.

### 1.3 Core Terms & Primitives
| Term | Concrete Definition |
| :--- | :--- |
| **Flicks (`i64` / `int53`)** | Exact integer time unit equal to $1 / 705{,}600{,}000\text{ s}$. Internal Rust/CBOR state uses `i64`; JS/SDK wire boundary uses branded `number` (`int53`, exact up to 147.75 days). |
| **Timeline Store** | Immutable state graph in Rust/WASM (`crates/muejam-kernel`, $\le 250\text{ KB}$ gz) with $O(1)$ snapshot-pointer undo, flat sorted interval index ($O(\log N + k)$), and canonical BLAKE3 checksums computed on commit/WAL flush. |
| **Media Pipeline** | Dedicated Media Worker (Mediabunny + WebCodecs + WebGPU `OffscreenCanvas`) paired with a Main-thread `AudioContext` / real-time `AudioWorklet` connected via a lock-free `SharedArrayBuffer` ring buffer. |
| **Code Mode Runtime** | Cloudflare Code Mode pattern (`discover()` + `execute()` + 3 fast-path read helpers) executing stripped TypeScript against `@muejam/sdk` inside QuickJS-WASM (local) or Cloudflare Dynamic Workers V8 Isolates (cloud). |
| **Editorial Verifier** | Two-stage validation gate: Stage 1 deterministic Rust invariants (`P0`, $<10\text{ ms}$) + Stage 2 boundary-triplet perceptual critic (`P1`), addressing the 14.0% resolution ceiling in *Timeline-Bench* (`arXiv:2609.35143`). |
| **Retention Loop** | YouTube Analytics (`audienceWatchRatio`) ingestion computing normalized excess log-retention decay $g_{\text{excess}}(u)$ ($u = t/T$) linked back to clip provenance to calibrate channel pacing priors (`P2`). |

---

## 2. Forensic Audit Baseline

Line-level audits of `youssef1892004/studio` (`main`, 225,766 LOC across 1,216 files) and `OpenCut-app/OpenCut` (`e6680107`, 7,918 LOC across 130 files, plus `opencut-classic` v0.3.0) establish the exact defects this greenfield design eliminates:

| Dimension | `youssef1892004/studio` (Audited) | `OpenCut-app/OpenCut` (+ `classic` v0.3) | **Muejam Studio Target** |
| :--- | :--- | :--- | :--- |
| **Footprint** | 225,766 LOC; 40 stray root scripts; **123.42 MB** = 4 duplicate `ffmpeg-core.wasm` files; `Timeline.tsx` 4,473 LOC. | ~1,600 hand-written LOC (80.2% `Cargo.lock` + shadcn stubs); `crates/media` has **0 `.rs` files**. | Modular monorepo; **0 MB** committed WASM/media; Rust kernel $\le 250\text{ KB}$ gz; file ceiling $\le 400$ LOC. |
| **Time & Space** | Float seconds; hardcoded 30 fps (`LayerRenderer:104`); `>100 s` voiceover divided by 1000; `x > 100` px/% flip bug. | Classic v0.3 `120 kHz` ticks are **non-integer** for 48 kHz (`2.5`), 44.1 kHz (`2.721`), and 90 kHz PTS (`1.333`). | **Flicks** (`705.6 MHz`) exact across every video, NTSC, audio & PTS rate; master-relative normalized affine matrix. |
| **Media Engine** | 7 conflicting renderers; `WebGPUCompositor` runs Canvas 2D on main thread; silent dummy AAC; unbounded `globalVideoPool`, unclosed `AudioContext` (3× decode), unawaited GPU lookahead. | `gpui` uses `blade-graphics` (0 `wgpu` in `Cargo.lock`), colliding with WebGPU; 6-OS LGPL FFmpeg lacks HW accel & web decoder; classic hit UI stutter & 25 storage migrations. | **1 Media Worker** (Mediabunny + WebCodecs + WebGPU + immediate `VideoFrame.close()`) + real-time `AudioWorklet` via SAB + OPFS WAL. |
| **AI & Scripting** | 6 AI pipelines (~42k LOC), raw JSON regex, 25s/180s timeout clashes, 2-job in-proc queue in 512 MB container (`max-old-space=4096`). | 0% built; README plans 4 separate surfaces (Editor API, Plugins, Scripting, raw MCP). | **1 `@muejam/sdk`** via **Code Mode** ($\le 1{,}000$ fixed tokens, pure `GenerateIntent`) + Editorial Verifier. |
| **Security & Billing** | Unauth S3 exfiltration (`/api/audio`, `/api/asset-proxy`, `/api/voice/preview`), blind SSRF redirect, `//evil.com` open redirect, `localStorage` JWT, Paymob TOCTOU double-credit. | 15-line Elysia stub; strong `bunfig.toml` 7-day npm release quarantine & `.prototools` pins. | Default-deny edge auth, `httpOnly` cookies, direct R2 `CORP`, allowlist-only stock HTTPS egress, atomic `PL/pgSQL` wallet/ledger. |

**Retained Patterns (Carried Forward Conceptually):**
1. Monotonic `timeline_rev` CAS + advisory locks (`studio`), moved from `blocks_json` to normalized Postgres + operational rebase.
2. Presigned direct-to-object-storage uploads + `HeadObject` verification + SHA-256 asset deduplication (`studio`).
3. Atomic **Reserve → Settle → Release** credit ledger + content-hash generation fingerprinting (`studio`).
4. Sequential Mediabunny decode + post-export structural/luma validation (`studio`), fixing lookahead cleanup and loud audio-error handling.
5. `JFA+1` SDF mask feathering & diff-based ripple solver (`opencut-classic` v0.3); 7-day supply-chain cooldown, `.prototools`, atomic `.partial→.complete` staging, and OKLCH tokens (`OpenCut` v2).
6. Versioned `AES-256-GCM` OAuth token crypto (`v1:iv:tag:ct`, `studio`) and narration pause continuity bounds (`0.15–0.35 s`).

---

## 3. Core Architecture & Mathematical Specification

### 3.1 Exact Timebase (`Flicks`) & Spatial Linear Algebra

**Eq. (1) — Flicks Timebase & Wire Boundary:**
$$\Phi = 705{,}600{,}000 = 2^9 \cdot 3^2 \cdot 5^5 \cdot 7^2\ \text{ticks/s}, \qquad \tau(p/q) = \frac{\Phi \cdot q}{p} \in \mathbb{Z}^+$$

| Rate / Domain | Rational $p/q$ | **Flicks ($\Phi q/p$)** | OpenCut v0.3 (`120 kHz`) |
| :--- | :--- | ---: | ---: |
| Standard Video (`24/25/30/60/120 fps`) | Integer Hz | `29,400,000` … `5,880,000` (exact) | `5,000` … `1,000` (exact) |
| NTSC Drop-Frame (`23.976/29.97/59.94`) | `24000/1001` … | `29,429,400`, `23,543,520`, `11,771,760` (exact) | `5,005`, `4,004`, `2,002` (exact) |
| **Audio (`44.1 / 48 / 96 / 192 kHz`)** | `44100` … `192000` | **`16,000` / `14,700` / `7,350` / `3,675` (exact)** | `2.7211` / `2.5` / `1.25` / `0.625` (drift) |
| **MPEG-TS Container PTS (`90 kHz`)** | `90,000 Hz` | **`7,840` (exact)** | `1.3333` (drift) |

- **Wire Boundary Rule:** Internal Rust state and CBOR WAL store signed `i64` (414.22-year span). The JS / `@muejam/sdk` / QuickJS boundary uses branded JS `number` (`int53`, exact up to $2^{53}-1$ flicks = **147.75 days**), eliminating `BigInt` JSON serialization failures while Rust enforces explicit `int53` range checks.

**Eq. (2) — Proxy-Invariant Spatial Transform & Handedness:**
Canvas space uses standard screen handedness (**$+x$ right, $+y$ down, $\theta > 0$ clockwise**). Every visual clip stores dimensionless position $\mathbf{p} \in \mathbb{R}^2$ (fraction of output canvas $(W, H)$; $(0.5, 0.5)$ is center; values outside $[0, 1]$ represent off-canvas motion cleanly), anchor $\mathbf{a} \in [0, 1]^2$, scale $\mathbf{s} = (s_x, s_y)$, and rotation $\theta$ (radians):

$$\mathbf{M} = \mathbf{T}(p_x W,\, p_y H) \cdot \mathbf{R}(\theta) \cdot \mathbf{S}(s_x,\, s_y) \cdot \mathbf{T}(-a_x w_0,\, -a_y h_0)$$

- **Ingest Normalization, `FitMode` & Proxy Invariance:** On ingest, MP4 `tkhd` orthogonal rotation ($90^\circ/180^\circ/270^\circ$) and non-square Pixel Aspect Ratio (PAR) are baked into logical display dimensions $(w_{\text{master}}, h_{\text{master}})$. Base draw extent $(w_0, h_0) = k_{\text{fit}} \cdot (w_{\text{master}}, h_{\text{master}})$ where:
  $$k_{\text{fit}} = \begin{cases} \min(W/w_{\text{master}},\, H/h_{\text{master}}), & \texttt{FitMode::Contain} \\ \max(W/w_{\text{master}},\, H/h_{\text{master}}), & \texttt{FitMode::Cover} \\ 1, & \texttt{FitMode::Native} \end{cases}$$
  Binding strictly to master dimensions (never decoded proxy dimensions) guarantees swapping a 720p proxy for a 4K master produces $0.0\text{ px}$ scale shift.

### 3.2 Timeline Store, Dirty-Track Flat Index, Magnetic-Sequence Ripple & Undo

Rather than over-engineering a history-dependent persistent Red-Black Merkle Tree (whose rotation bits depend on insertion history and break deterministic structural hashing), Muejam Studio cleanly separates **undo**, **indexing**, and **canonical hashing**:
1. **Immutable Snapshots & $O(1)$ Undo/Redo:** Every committed edit compiles to an atomic `Transaction` $\Delta = \langle \text{tx\_id},\, r_{\text{base}},\, \text{ops},\, \text{ops}^{-1},\, \text{provenance} \rangle$ over structurally-shared immutable tracks (`overlay[]`, `main`, `audio[]`, `caption[]`) with discriminated media enums (`Video | Image | Audio | Vector | Caption | Generator`). Local Undo/Redo restores the previous immutable snapshot pointer in **$O(1)$** (200-step ring). Live drag previews mutate transient draft state without hashing or WAL writes; canonical `BLAKE3` hashing and WAL append fire strictly on transaction commit (`pointerup`).
2. **Canonical Logical Hash:** On commit/WAL flush, `doc_hash = BLAKE3(canonical_cbor(S))` hashes entities sorted canonically by `(track_id, t_start, clip_uuid)` — guaranteed history-independent so $\text{hash}(\text{apply}(\text{apply}(S, \Delta), \Delta^{-1})) = \text{hash}(S)$.
3. **Dirty-Track Flat Sorted Interval Index:** Only modified ("dirty") tracks rebuild their contiguous prefix-max array ($< 0.2\text{ ms}$ at $N = 10{,}000$; never rebuilt per playback frame), delivering **$O(\log N + k)$** cache-local playhead queries.
4. **Ordered Magnetic-Sequence Ripple & Content-Locked Anchor Links:**
   - Magnetic tracks (`main`) store a contiguous ordered sequence $[c_0, c_1, \dots, c_{m-1}]$ with preserved clip durations $d_k = t_k^{\text{end}} - t_k^{\text{start}}$ and explicit `Gap` items wherever intentional silence is required (disallowing ambiguous implicit gaps).
   - **Eq. (3) — Ordered Magnetic-Sequence Ripple & Speed-Exact Content-Locked Anchors:**
     $$\forall k > i:\;\; t_k^{\text{start,post}} = t_{k-1}^{\text{end,post}},\;\; t_k^{\text{end,post}} = t_k^{\text{start,post}} + d_k \qquad \big(\text{delete } c_i \implies \text{repack from } t_{i-1}^{\text{end,post}},\text{ or } 0 \text{ if } i=0\big)$$
     $$\text{anchor}(o) = (c_k,\, s_{\text{pts}}) \implies t_o = t_k^{\text{start}} + \frac{s_{\text{pts}} - t_k^{\text{in}}}{v_k} \qquad \big(s_{\text{pts}} \notin [t_k^{\text{in}},\, t_k^{\text{out}}] \implies \text{orphan policy}\big)$$
   - Non-magnetic overlay tracks permit free placement without disturbing neighbors. Anchoring overlays/captions to parent source media time (`anchor: { clip_id, source_pts_flicks }`) under constant clip speed $v_k > 0$ (`P0`, generalizing to $\phi_k^{-1}(s_{\text{pts}})$ for `P1` curved ramps) preserves exact A/V sync across moves, ripples, and left-edge head trims. Deleting a parent clip or trimming $s_{\text{pts}}$ outside $[t_k^{\text{in}},\, t_k^{\text{out}}]$ triggers the explicit **orphan-anchor policy** (default: `detach` to current timeline time; optional `cascade_delete` flag in `RippleDelete`/`Trim`).

### 3.3 Seven-Context Browser Threading, Zero-Copy Video, NLE Foundations & Audio DSP

**Correct Browser Threading Model (7 Execution Contexts / 5 Dedicated Workers + Audio Thread + Main Thread):** Because `AudioContext` and `AudioWorklet` do not exist inside Dedicated Web Workers—and because terminating/tearing down the WebGPU ASR Inference Worker must never drop active OPFS `SyncAccessHandle` locks—storage and ASR execute in **separate dedicated workers**:

```mermaid
flowchart TB
  subgraph MAIN["1. Main Window Thread (Thin React Shell — 0 Re-renders/s Playback)"]
    UI["Controls · Canvas Timeline · Inspector · Visual Diff"]
    AC["AudioContext Lifecycle & Output Routing"]
  end

  subgraph AT["2. OS Real-Time Audio Thread (AudioWorkletProcessor)"]
    AW["Lock-Free Stereo SAB Consumer · Atomic Sample Clock · Sample-Peak Preview Limiter"]
  end

  subgraph KW["3. Kernel Worker (Rust/WASM <=250 KB)"]
    KD["Immutable Snapshots O(1) · Dirty-Track Interval Index · Sequence Ripple · Stage 1 Verifier"]
  end

  subgraph MW["4. Media Worker (OffscreenCanvas + WebGPU + WebCodecs)"]
    MB["Mediabunny Progressive Demux/Mux (PTS-Indexed VFR · encodeQueueSize Gate)"]
    WC["WebCodecs HW Decode: importExternalTexture -> queue.submit() -> close() + AudioData.close()"]
    WG["WebGPU Graph: Optional HDR Tone-Map + JFA+1 + Lazy crates/muejam-text (<=500 KB)"]
    AD["Chunked Audio Decode & Soft-Knee Duck Mix (2-4s Window -> Single Stereo SAB Ring)"]
  end

  subgraph SW["5. Sandbox Worker (@jitl/quickjs-ng, 32 MiB Cap)"]
    QS["ts-blank-space (~5KB) + quickjs-ng ES2023 + Local WAL-Synced Kernel Slice"]
    DI["Pure Dry-Run -> DeltaBundle (Declarative GenerateIntent Only)"]
  end

  subgraph OP["6. Storage Worker (Persistent OPFS Locks)"]
    OPFS["OPFS SyncAccessHandle (WAL, Throttled Short-GOP Proxies, Peaks) + Direct R2 CORP"]
  end

  subgraph AIW["7. Isolated ASR Inference Worker (Independent Lifecycle)"]
    ASR["Parakeet TDT 0.6B WebGPU (Own Device · Full Teardown <=2s Idle · <=1.5 GiB Cache)"]
  end

  UI -->|"Atomic Tx"| KD
  DI -->|"DeltaBundle"| KD
  KD -->|"FramePlan[t]"| WG
  KD <-->|"WAL Sync"| QS
  KD <-->|"WAL Append"| OPFS
  AC <-->|"Control"| AW
  AW -->|"SAB Atomic Audio PTS (Master Clock)"| UI
  AW -->|"SAB Atomic Audio PTS (Video Slave ±15ms)"| WG
  AD -->|"Lock-Free SAB PCM Ring"| AW
  OPFS <-->|"Sync Bytes / Proxies"| MB
  OPFS -->|"Audio Chunks"| ASR
  ASR -->|"Word Flicks JSON"| KD
  MB --> WC --> WG
  MB --> AD
```

#### A. Five Mandatory NLE Media Foundations
1. **Audio-Master Clock Slaving (Worklet Atomic Counter):** `AudioWorkletProcessor` publishes a monotonic atomic sample counter directly to SAB (compensated by `AudioContext.baseLatency + outputLatency` fallback when `getOutputTimestamp()` returns `0`/glitches across Bluetooth switches). Both the Media Worker video presentation loop ($\pm 15\text{ ms}$ slave tolerance) and the Main Thread timeline playhead read this SAB word with zero React `useState` ticks.
2. **Strict `queue.submit()` Before `VideoFrame.close()`, Immediate `AudioData.close()` & Tiered `GPUTexture` Cache:** Hardware decoders (NVDEC/VideoToolbox/MediaCodec) expose small Decoded Picture Buffers (~8–16 surfaces); holding open `VideoFrame`s deadlocks `VideoDecoder`. Zero open `VideoFrame`s or `AudioData` objects are cached: every `VideoFrame` runs `importExternalTexture(frame)` $\rightarrow$ encode render pass $\rightarrow$ **`device.queue.submit([cmdBuf])` strictly *before* `frame.close()`** in `try/finally`; every decoded `AudioData` calls `copyTo()` into the rolling chunk buffer followed immediately by **`audioData.close()`** in `try/finally`. Managed `GPUTexture` cache caps use explicit device tiers: **128 MiB** (mobile/integrated $\le 4\text{ GB}$ RAM), **256 MiB** (standard desktop), **512 MiB** (high-tier desktop).
3. **10-Bit HDR Tone-Mapping (Optional `P0` Toggle):** The WGSL ingest shader inspects `VideoFrame.colorSpace` (`transfer: 'pq' | 'hlg'`, `primaries: 'bt2020'`) and applies optional ACES/Hable filmic tone-mapping into linear Rec.709 working space.
4. **VFR Support & Speed Control (`P0` Constant / `P1` Curved Ramps):** Smartphone Variable Frame Rate (VFR) streams are indexed strictly by container PTS sample tables (never `frame_idx / fps`). `P0` ships constant clip speed multipliers with pitch-preserving stretch; `P1` adds monotonic curved speed ramps $\phi(t) = \int_0^t v(\tau)\,d\tau$ ($v(\tau) > 0$) with WSOLA audio time-stretch.
5. **Throttled Short-GOP Proxies, Encoder Backpressure, `JFA+1` Masks & Lazy Caption WASM:** Long-GOP ($\text{GOP} > 60$) or 4K+ imports generate throttled GOP-yield OPFS proxies (**720p H.264, `GOP = 15–30`**; skipped or cloud-routed without H.264 `VideoEncoder`). Export loops strictly gate submission via `encodeQueueSize` backpressure (awaiting `dequeue` when `VideoEncoder.encodeQueueSize > 6` or `AudioEncoder.encodeQueueSize > 8`). Mask feathering runs **`JFA+1`** ($\lceil \log_2 R \rceil + 1$ passes, $O(WH \log_2 R)$ near-exact Euclidean SDF; Rong & Tan, I3D 2006). Captions shape and rasterize via a **separate lazy-loaded WASM module (`crates/muejam-text`, $\le 500\text{ KB}$ gz)** bundling **HarfRust + Swash/MSDF + a static RGBA bitmap emoji atlas in `P0`** (`COLRv1` vector emoji in `P1`; **`unicode-bidi`** ahead of HarfRust for Phase 2 mixed English/Arabic RTL runs).

#### B. Chunked Media-Worker Audio DSP, Soft-Knee Ducking & Two-Pass BS.1770-4
- **Bounded Streaming Audio & DSP Bus Placement:** Never decode whole assets into resident float32 PCM (1 hr stereo 48 kHz f32 = `1.29 GiB`). The **Media Worker** decodes stems in rolling **2–4 s chunks** (closing every `AudioData` immediately after `copyTo()`), applies **Eq. (4) lookahead soft-knee ducking** across stems directly inside the chunk window, and pushes **one pre-ducked stereo master PCM stream** into the lock-free SAB ring buffer. `AudioWorkletProcessor` stays minimal on the OS real-time audio thread (consuming the stereo SAB ring + lightweight sample-peak preview limiter), eliminating multi-stem SAB buffers and cross-thread lookahead jitter. Waveform peaks compute once on ingest into OPFS mipmaps (`peaks/<sha256>.f32`).
- **Eq. (4) — Branching 1-Pole Linear Envelope & Giannoulis et al. (JAES 2012) Quadratic Soft-Knee Ducking:**
  Stereo sidechain channels reduce via peak mono magnitude $m[n] = \max(|x_{\text{sc},L}[n + \Delta_{\text{la}}]|,\, |x_{\text{sc},R}[n + \Delta_{\text{la}}]|)$ (zero-padded past `duration - Δ_la`, $\Delta_{\text{la}} = 80\text{ ms}$). Smoothing in the **linear domain** prior to dB conversion avoids AC zero-crossing bias, with time-constant coefficients $\alpha_a = e^{-1/(f_s \tau_a)}$ ($\tau_a = 15\text{ ms}$) and $\alpha_r = e^{-1/(f_s \tau_r)}$ ($\tau_r = 250\text{ ms}$):

  $$e_{\text{lin}}[n] = \begin{cases} (1 - \alpha_a)\,m[n] + \alpha_a\,e_{\text{lin}}[n-1], & m[n] > e_{\text{lin}}[n-1] \\ (1 - \alpha_r)\,m[n] + \alpha_r\,e_{\text{lin}}[n-1], & \text{otherwise} \end{cases}, \qquad L[n] = 20\log_{10}(e_{\text{lin}}[n] + \epsilon),\;\; \epsilon = 10^{-6}$$

  The $C^1$-continuous quadratic soft-knee curve (Giannoulis et al., JAES 2012; threshold $T$, ratio $R > 1$, knee width $W_k > 0$) attenuates music via $y_{\text{mus}}[n] = x_{\text{mus}}[n] \cdot 10^{\text{GR}(L[n])/20}$:

  $$\text{GR}(L) = \begin{cases} 0, & L < T - \frac{W_k}{2} \\[4pt] -\dfrac{(1 - 1/R)\left(L - T + \frac{W_k}{2}\right)^2}{2W_k}, & \left|L - T\right| \le \dfrac{W_k}{2} \\[8pt] -(1 - 1/R)(L - T), & L > T + \frac{W_k}{2} \end{cases}$$

- **Eq. (5) — Two-Pass ITU-R BS.1770-4 Loudness Mastering (With Silence & Peak-Ceiling Guards):**
  Real-time preview applies per-clip loudness gain + lightweight sample-peak limiter in `AudioWorkletProcessor`. Export mastering runs a 2-pass K-weighted BS.1770-4 pass + **4× oversampled true-peak limiter**, averaging **linear mean-square power $J_j = \sum_c G_c z_{c,j}$** over blocks $M$ surviving both $-70\text{ LKFS}$ absolute and $L_{\text{abs}} - 10\text{ LU}$ relative gates:

  $$L_{\text{int}} = \begin{cases} \text{skip normalization}, & |M| = 0\ \text{(all-silence)} \\ -0.691 + 10\log_{10}\!\left(\dfrac{1}{|M|}\sum_{j \in M} J_j\right), & |M| > 0 \end{cases}$$

  Target: **$-14.0 \pm 0.5\text{ LUFS}$** subject to hard **$\le -1.0\text{ dBTP}$** true-peak precedence (on extreme high-crest-factor audio, makeup gain is capped before engaging $> 3\text{ dB}$ limiter compression so transients are never crushed).

### 3.4 Code Mode Runtime (`@muejam/sdk`) & Editorial Verifier

1. **Minimal 2-Primitive Code Mode Surface (Cloudflare Code Mode + Anthropic PTC):**
   - `discover(query: string)` — progressive disclosure over typed `@muejam/sdk` declarations ($\le 1{,}000$ fixed baseline prompt tokens vs. 150k–1.17M raw MCP schema tokens: **98.7%–99.9% reduction**).
   - `execute(code: string, mode: "dry_run" | "propose")` — strips erasable TypeScript using **`ts-blank-space`** (~5 KB gz, preserving exact line/column numbers for stack traces) and runs ES2023 JS inside the **`@jitl/quickjs-ng-wasmfile-*`** WASM variant (explicitly `quickjs-ng` patched past `CVE-2026-1145`, not Bellard's default QuickJS; 10–25 ms start, 2–4 MiB idle / 32 MiB cap, 500 ms CPU fuel) locally, or **Cloudflare Dynamic Workers V8 Isolates** (5–50 ms start, host-bound RPC secrets) on cloud.
   - **Fast-Path Boundary Rule (<10 Tools Nuance):** Three direct single-turn read helpers (`getSummary`, `getSelection`, `getPlayheadFrame`) avoid wrapper latency on trivial reads.
2. **Local WAL-Synced Kernel Slice (Zero Cross-Worker Lock):** The Sandbox Worker loads its own $\le 250\text{ KB}$ `muejam-kernel` WASM slice kept in sync via compact WAL deltas, executes on a local CoW fork, and emits ONLY a pure `DeltaBundle` back to the Kernel Worker.
3. **Pure `execute()` & Prompt-Injection Defense (`GenerateIntent`):** `execute()` is **strictly side-effect-free**. Calling `tx.generate(...)` only inserts declarative `GenerateIntent` placeholder nodes into the `DeltaBundle`; paid API calls execute **only after** pre-flight cost estimation, user approval (or workspace budget policy), and atomic wallet reservation.
4. **Two-Stage Editorial Verifier (Addressing *Timeline-Bench*, `arXiv:2609.35143`):**
   - **Stage 1 — Deterministic Rust Hard Invariants (`P0`, $<10\text{ ms}$):** Enforces 0-flick AV alignment, strict media-type bindings, bounded pause gaps ($0.15\text{–}0.35\text{ s}$ when requested), non-blank frame luma ($\sigma_Y^2 > \epsilon$), $-1.0\text{ dBTP}$ ceiling, and caption safe-zone bounds.
   - **Stage 2 — Multimodal Perceptual Critic (`P1`, $K \le 2$ bounded repair):** Renders boundary contact-sheet triplets $(t_{\text{cut}} - 2\Delta f,\; t_{\text{cut}},\; t_{\text{cut}} + 2\Delta f)$ + cadence metadata before user diff approval, with SHA-256 asset caching preventing re-billing on repair passes.

### 3.5 Semantic Editing, $L_1$ Auto-Reframe (`P1`) & Retention Loop (`P2`)

1. **Isolated WebGPU ASR (`P0`):** Parakeet TDT 0.6B runs inside a **dedicated Inference Worker** (isolated from OPFS `SyncAccessHandle` locks and the Media Worker's WebGPU device), with explicit GPU teardown $\le 2\text{ s}$ on idle and $\le 1.5\text{ GiB}$ OPFS model cache cap. Every word maps bijectively to exact Flicks `[t_a, t_b)` so transcript deletions compile directly to `Split + RippleDelete` ops.
2. **Eq. (6) — Quadrature-Normalized Convex $L_1$ Auto-Reframe (`P1`, 16:9 → 9:16):**
   Active Speaker Detection + global Dynamic Programming chooses clean discrete speaker cuts vs. continuous shots. Within each continuous shot ($T \ge 4$, sampled on canonical $\Delta t = 1/30\text{ s}$ grid), crop center $\mathbf{c}$ solves:

   $$\min_{\mathbf{c}}\; \Delta t\!\left[\lambda_0 \sum_{t=1}^{T} w_t |c_t - s_t| + \lambda_1 \sum_{t=1}^{T-1} \frac{|\Delta_1 c_t|}{\Delta t} + \lambda_2 \sum_{t=1}^{T-2} \frac{|\Delta_2 c_t|}{\Delta t^2} + \lambda_3 \sum_{t=1}^{T-3} \frac{|\Delta_3 c_t|}{\Delta t^3}\right] \quad \text{s.t.}\;\; c_{\min} \le c_t \le c_{\max}$$

   where $\Delta_1 c_t = c_{t+1}-c_t$, $\Delta_2 c_t = c_{t+2}-2c_{t+1}+c_t$, $\Delta_3 c_t = c_{t+3}-3c_{t+2}+3c_{t+1}-c_t$, and normalized crop bounds $c_{\min} = w_{\text{crop}}/2,\; c_{\max} = 1 - w_{\text{crop}}/2$ (for target crops narrower than source), yielding sparse tripod-static holds ($\Delta_1 = 0$) and constant-velocity pans ($\Delta_2 = 0$) invariant to source frame rate.
3. **Eq. (7) — Log-Capped Bin-Normalized Excess Retention Decay (`P2`, YouTube Primary):**
   Standardized on normalized timeline coordinate $u_k = k/B_v \in (0, 1]$ ($B_v = 100$ 1% bins, $\Delta u = 1/B_v$) with discrete log-retention velocity and log-capped, bin-normalized video weights $w_{v,k} = \min(\ln(1 + n_v),\, w_{\text{cap}}) / B_v$ ($\mathbf{W} = \text{diag}(w_{v,k})$) so one viral 500k-view video neither overwhelms $\gamma \boldsymbol{\beta}_{\text{niche}}$ nor inflates 100 correlated bins as 100 independent samples:

   $$g(u_k) = \frac{\ln \max(R(u_{k-1}), \epsilon) - \ln \max(R(u_k), \epsilon)}{\Delta u}, \qquad g_{\text{excess}}(u_k) = g(u_k) - g_{\text{base}}(u_k), \qquad \hat{\boldsymbol{\beta}}_{\text{ch}} = (\mathbf{X}^\top \mathbf{W} \mathbf{X} + \gamma \mathbf{I})^{-1}(\mathbf{X}^\top \mathbf{W} \mathbf{g}_{\text{excess}} + \gamma \boldsymbol{\beta}_{\text{niche}})$$

   Subtracting position-baseline decay $g_{\text{base}}(u_k)$ isolates editing craft from intro/outro position effects, permits rewatch spikes ($R > 1,\, g < 0$), and clamps at $\epsilon = 10^{-4}$. Live API ingestion targets **YouTube Analytics** (`audienceWatchRatio`, 24–72 h lag, minimum view threshold); TikTok/Reels use manual CSV import.

---

## 4. Specific Requirements (ISO 29148 Clause 9.6)

Verification legend: **`T`** = Automated Test, **`A`** = Static/Math Analysis, **`I`** = Inspection, **`D`** = Demonstration.

### 4.1 External Interfaces (`REQ-INT`)
| ID | Interface | Normative Requirement (`shall`) | Pri | Ver |
| :--- | :--- | :--- | :-: | :-: |
| `REQ-INT-01` | **Web Studio UI** | The client shall provide a CapCut-class minimalist OKLCH workspace (Media/Transcript Bin, WebGPU Viewport, Canvas Timeline, Inspector, Co-Director Diff Drawer) with keyboard shortcuts and WCAG 2.1 AA focus navigation. | **P0** | D, I |
| `REQ-INT-02` | **Unified `@muejam/sdk`** | The system shall expose one SemVer-typed TypeScript SDK shared identically across Code Mode Agents (`P0`), In-Editor Scripts (`P1`), Plugins (`P2`), and Headless CLI (`P2`). | **P0** | T, I |
| `REQ-INT-03` | **Browser Capabilities** | The runtime shall probe WebGPU, WebCodecs (`isConfigSupported`), AudioWorklet, SAB, and OPFS at startup, routing unsupported codecs/encoders cleanly via the §7.2 Fallback Matrix. | **P0** | T, D |
| `REQ-INT-04` | **Provider Adapters** | All LLM, TTS, Gen-Media, Cloud ASR, Stock, and Billing integrations shall sit behind stateless typed adapter interfaces with zero hardcoded provider model IDs in core services. | **P0** | I, T |
| `REQ-INT-05` | **OpenTimelineIO** | The studio shall import and export `.otio` timelines preserving exact Flicks rational timing, track topology, markers, and clip provenance. | **P1** | T |
| `REQ-INT-06` | **Publishing & Analytics** | The platform shall support OAuth 2.0 PKCE full-page redirect flows for YouTube Data/Analytics (resumable upload + `audienceWatchRatio`) plus CSV retention import for TikTok/Reels. | **P2** | T, D |

### 4.2 Timeline Core & Media Engine (`REQ-TIM`, `REQ-MED`)
| ID | Area | Normative Requirement (`shall`) | Pri | Ver |
| :--- | :--- | :--- | :-: | :-: |
| `REQ-TIM-01` | **Flicks Clock** | Internal Rust/CBOR state shall store all timestamps and durations as `i64` Flicks ($\Phi = 705{,}600{,}000\text{ Hz}$); JS/SDK boundaries shall enforce branded `int53` numbers with overflow guards. | **P0** | T, A |
| `REQ-TIM-02` | **Store & Index** | The kernel shall maintain immutable structurally-shared tracks (`overlay`, `main`, `audio`, `caption`) with dirty-track-only flat sorted interval index rebuilds ($O(\log N + k)$ queries) and canonical BLAKE3 hashes deferred strictly to transaction commit (`pointerup`). | **P0** | T, A |
| `REQ-TIM-03` | **Atomic Undo** | Every committed edit shall execute as an atomic `Transaction`; local undo/redo shall restore the prior immutable snapshot in $O(1)$, and applying $\Delta^{-1}$ shall produce the identical canonical BLAKE3 hash. | **P0** | T |
| `REQ-TIM-04` | **Sequence Ripple** | Magnetic-track ripple shall pack ordered clip sequences preserving durations (Eq. 3, explicit `Gap` items, delete base case) and evaluate speed-exact content-locked anchors $t_o = t_k^{\text{start}} + (s_{\text{pts}} - t_k^{\text{in}})/v_k$ with `detach`/`cascade_delete` orphan handling on delete or out-of-range trim. | **P0** | T |
| `REQ-TIM-05` | **Affine & Proxy** | Visual transforms shall evaluate Eq. (2) with $+y$ down / CW $\theta$, baked orthogonal `tkhd`/PAR metadata, and explicit `FitMode` (`Contain`/`Cover`/`Native`) bound strictly to master source dimensions (0 px proxy-swap drift). | **P0** | T |
| `REQ-TIM-06` | **Type Discipline** | The kernel shall enforce discriminated media enums (`Video\|Image\|Audio\|Vector\|Caption\|Generator`), rejecting invalid track or decoder bindings before commit. | **P0** | T |
| `REQ-TIM-07` | **VFR & Speed** | Frame lookup shall index container PTS tables (supporting VFR footage); `P0` shall support constant clip speed multipliers with pitch preservation, and `P1` shall evaluate monotonic warp integrals $\phi(t)$ with WSOLA audio stretch. | **P0/P1** | T |
| `REQ-MED-01` | **7-Context Isolation** | Video compositing & rolling-chunk audio mixing/ducking shall run in Media Worker (`OffscreenCanvas`), streaming one pre-ducked stereo SAB ring to Main-thread `AudioContext`/`AudioWorklet`; OPFS Storage and ASR Inference shall run in separate dedicated workers. | **P0** | T, D |
| `REQ-MED-02` | **Audio-Master Clock** | `AudioWorkletProcessor` shall publish a monotonic atomic sample counter to SAB (with `baseLatency + outputLatency` compensation); video presentation shall slave to audio PTS within $\pm 15\text{ ms}$ with 0 React root re-renders/s. | **P0** | T, D |
| `REQ-MED-03` | **DPB & Handle Safety** | Every `VideoFrame` shall run `importExternalTexture()` $\rightarrow$ **`device.queue.submit()` strictly before `frame.close()`**, and every `AudioData` shall call `audioData.close()` immediately after `copyTo()` inside `try/finally` (0 cached handles); `GPUTexture` cache shall obey `128/256/512 MiB` caps. | **P0** | T |
| `REQ-MED-04` | **HDR & `JFA+1`** | The WGSL render graph shall provide an optional 10-bit HLG/PQ (`BT.2100`) to Rec.709 tone-map toggle on ingest and run `JFA+1` ($O(WH \log_2 R)$) for arbitrary-radius mask feathering. | **P0** | T |
| `REQ-MED-05` | **Lazy WASM Captions** | Kinetic captions shall shape and rasterize via a **separate lazy-loaded WASM module (`crates/muejam-text` $\le 500\text{ KB}$ gz: HarfRust + Swash/MSDF + static RGBA bitmap emoji in `P0`, `COLRv1` in `P1`, `unicode-bidi` RTL in `P2`)** with zero OS Canvas 2D text and safe-zone clamping. | **P0** | T, I |
| `REQ-MED-06` | **Chunked Audio DSP** | Media Worker shall decode stems in rolling 2–4 s chunks, cache OPFS peaks, apply Eq. (4) branching 1-pole soft-knee ducking before the stereo SAB ring (Worklet runs sample-peak preview limiter), run 2-pass Eq. (5) BS.1770-4 + 4× oversampled `-1.0 dBTP` export mastering (`|M|=0` guard), and fail loudly on errors. | **P0** | T |
| `REQ-MED-07` | **Proxy & Backpressure** | Long-GOP ($\text{GOP} > 60$) or 4K+ imports shall build throttled GOP-yield `720p H.264 GOP=15-30` OPFS proxies (skip/cloud-fallback without H.264 `VideoEncoder`); export loops shall enforce `encodeQueueSize` backpressure (`VideoEncoder > 6` / `AudioEncoder > 8` awaits `dequeue`), streaming to OPFS/`WritableStream` with post-mux checks. | **P0** | T |
| `REQ-MED-08` | **Cloud Render Parity** | Cloud Headless Render Workers (Rust `wgpu` + NVENC/FFmpeg mux) shall execute identical specs from R2 achieving **$\text{SSIM} \ge 0.995$ on pre-encode RGBA frames** (matched GPU backend) vs. browser output; browser WebGPU `device.lost` shall rebuild pipelines cleanly. | **P1** | T |

### 4.3 Code Mode, Semantic Editing, Extensibility & Publishing (`REQ-AGT`, `REQ-SEM`, `REQ-EXT`, `REQ-PUB`)
| ID | Area | Normative Requirement (`shall`) | Pri | Ver |
| :--- | :--- | :--- | :-: | :-: |
| `REQ-AGT-01` | **Code Mode Surface** | Agent execution shall expose `discover(query)` + `execute(code, mode)` ($\le 1{,}000$ fixed baseline prompt tokens) plus 3 direct single-turn read helpers (`getSummary`, `getSelection`, `getPlayheadFrame`). | **P0** | T, A |
| `REQ-AGT-02` | **Local/Cloud Sandbox** | Local scripts shall strip erasable TS via `ts-blank-space` (~5 KB gz) and run in patched `@jitl/quickjs-ng-wasmfile-*` ($\le 32\text{ MiB}$, 500 ms fuel, local WAL-synced kernel slice, zero DOM/net/secrets); cloud scripts shall run in Cloudflare Dynamic Workers V8 Isolates with host-bound RPC secrets. | **P0** | T, I |
| `REQ-AGT-03` | **Pure Diff & Spend Guard** | `execute()` shall be strictly side-effect-free: `tx.generate()` emits only declarative `GenerateIntent` nodes; paid API calls execute only after cost quote, user/policy approval, and credit reservation. Every run renders a Visual Timeline Diff prior to commit. | **P0** | T, D |
| `REQ-AGT-04` | **Stage 1 Verifier** | Every agent `DeltaBundle` shall pass deterministic Rust Hard Invariants ($<10\text{ ms}$: 0-flick sync, valid media types, non-blank luma, safe-zone & loudness bounds) before commit. | **P0** | T |
| `REQ-AGT-05` | **Stage 2 Critic & Director** | The Prompt/Script-to-Timeline Director shall synthesize editable multi-track drafts verified by Stage 2 boundary-triplet perceptual critique ($K \le 2$ bounded repair) with SHA-256 asset caching preventing re-billing. | **P1** | T, D |
| `REQ-AGT-06` | **Audio Continuity** | Director narration placement shall use measured audio durations (never LLM estimates) enforcing configurable pause bounds ($0.15\text{–}0.35\text{ s}$) unless marked as dramatic beats. | **P1** | T |
| `REQ-SEM-01` | **Isolated WebGPU ASR** | Local ASR (Parakeet TDT 0.6B) shall run in a dedicated Inference Worker with explicit WebGPU teardown on idle and $\le 1.5\text{ GiB}$ OPFS model cache cap; CrisperWhisper verbatim disfluency mode shall be available as an optional `P1` pass. | **P0** | T, D |
| `REQ-SEM-02` | **Text Rough-Cut** | Deleting/reordering transcript words or invoking silence excision ($\delta_{\text{pad}} \in [30, 150]\text{ ms}$) shall compile bijectively to `Split + RippleDelete` / `Move` transactions. | **P0** | T, D |
| `REQ-SEM-03` | **Auto-Reframe ($L_1$+DP)** | Aspect reframing (`16:9 ↔ 9:16/1:1/4:5`) shall combine Active Speaker Detection, global DP speaker switching, and rate-normalized Eq. (6) convex $L_1$ path optimization. | **P1** | T |
| `REQ-SEM-04` | **Highlights** | Multimodal highlight ranking (prosodic energy + semantic novelty + scene boundaries) shall generate editable vertical sub-timelines. | **P1** | T, D |
| `REQ-EXT-01` | **Recipes & Scripting** | `P0` shall support declarative JSON Editing Recipes shareable via public `muejam.com/r/<slug>` links (1-click apply caption style, ducking & silence params) plus Brand Kits; `P1` shall add the In-Editor TypeScript Scripting Tab inside QuickJS-WASM. | **P0/P1** | D, T |
| `REQ-EXT-02` | **Plugin Sandbox & WGSL** | Third-party plugins shall declare granular capability manifests (`timeline:read\|write`, `shader:wgsl`, `ui:panel`, `net:allowlist`); all custom WGSL shall pass static Naga/Tint bounded-loop verification before GPU compilation. | **P2** | T, I |
| `REQ-EXT-03` | **Headless Batch CLI** | A Headless CLI/API shall render parameterized Code Mode variants locally or on Cloud Render Workers with deterministic provenance. | **P2** | T |
| `REQ-PUB-01` | **Direct Publish** | Resumable direct publishing to YouTube shall link `external_video_id` immutably to the rendered `doc_hash`. | **P2** | D, T |
| `REQ-PUB-02` | **Retention Loop** | Excess log-retention decay (Eq. 7) shall ingest YouTube `audienceWatchRatio` (plus CSV import for TikTok/Reels), flag leak clips on the timeline, and update channel pacing priors. | **P2** | T, D |
| `REQ-PUB-03` | **Credit Ledger** | Paid AI & Cloud Render operations shall enforce atomic **Reserve → Settle → Release** accounting with lease-expiry recovery so failures release holds and retries never double-bill. | **P0** | T |

### 4.4 Performance & Resource Budgets (`REQ-PERF`)
| ID | Metric | Mandatory Target (SLA) | Verification |
| :--- | :--- | :--- | :--- |
| `REQ-PERF-01` | **Playback FPS** | $\ge 60.0\text{ fps}$ (p99 $\le 16.6\text{ ms}$) on 1080p60 (6 visual tracks + MSDF captions + 4 audio stems); **0 React root re-renders/s**. | Playwright + WebGPU + React Profiler |
| `REQ-PERF-02` | **Scrub Latency** | $\le 16.6\text{ ms}$ intra-GOP / cached; $\le 45\text{ ms}$ random seek on 720p `GOP=15-30` OPFS proxy. | 1,000-seek Worker benchmark |
| `REQ-PERF-03` | **Kernel Latency** | Interval query $\le 0.05\text{ ms}$ ($O(\log N + k)$) and $O(1)$ snapshot undo $\le 0.2\text{ ms}$ at $N = 10{,}000$ clips. | Rust `criterion` WASM benchmark |
| `REQ-PERF-04` | **Hardware Export** | 30 s 1080p30 composited multi-track local export in **$\le 5.0\text{ s}$** ($\ge 180\text{ fps}$ composited; $\ge 6\times$ real-time on M-series / RTX-class GPU). | End-to-end WebCodecs export CI test |
| `REQ-PERF-05` | **GPU & Leak Caps** | **0 cached open `VideoFrame`s or `AudioData` handles**; managed `GPUTexture` pool $\le 128/256/512\text{ MiB}$ by tier; JS heap drift $\le 15\text{ MiB}$ across 1k edits + 5 exports; **0 leaked** handles. | Handle-tracker + heap snapshot gate |
| `REQ-PERF-06` | **Code Mode Budget** | QuickJS start $\le 25\text{ ms}$; RAM $\le 4\text{ MiB}$ idle / $32\text{ MiB}$ cap; fixed SDK prompt $\le 1{,}000\text{ tokens}$; CPU abort $500\text{ ms}$. | Sandbox harness + CI token gate |
| `REQ-PERF-07` | **On-Device ASR** | Parakeet TDT 0.6B WebGPU $\ge 15\times$ RTF integrated GPU ($\ge 45\times$ discrete); `device.destroy()` invoked + ASR Worker terminated $\le 2\text{ s}$ post-job with 0 retained GPU buffer refs. | WebGPU ONNX + teardown benchmark |
| `REQ-PERF-08` | **Cold Open** | Local OPFS project interactive $\le 250\text{ ms}$; cloud-synced timeline visible $\le 800\text{ ms}$ (`Promise.all` hydration). | Web Vitals CI trace |

### 4.5 Data, Storage & Asset Promotion (`REQ-DATA`)
1. **Local-First OPFS Store (`REQ-DATA-01`, `P0`):** `/opfs/projects/<id>/` holds `strata.wal` (append-only CBOR), `snapshot.bin`, `/media/<sha256>` (originals + short-GOP proxies), `/peaks/<sha256>.f32`, and `/semantic/<sha256>.json`, accessed via Worker `createSyncAccessHandle()` with `navigator.storage.persist()` requested on creation.
2. **OPFS → R2 Promotion State Machine (`REQ-DATA-02`, `P0`):** Assets remain strictly `LocalOnly` by default. Invoking Cloud Render, Cloud Agents, or Multi-Device Sync transitions referenced assets explicitly through `LocalOnly → Hashing → Uploading (Presigned PUT) → Verified (HeadObject) → CloudBacked`, surfacing upload progress and size confirmation to the user.
3. **Normalized Tenant-Scoped Cloud Postgres (`REQ-DATA-03`, `P0`):** Accessed from Cloudflare Workers via Neon HTTP serverless driver (never module-scope TCP `pg` pools). All multi-step financial mutations run inside **single-statement PostgreSQL `PL/pgSQL` functions** (`reserve_credits`, `settle_or_release_credits`, `settle_billing_webhook`) executing `SELECT ... FOR UPDATE` atomically over one Neon HTTP call (resolving stateless HTTP interactive-transaction limits). Postgres `BIGINT` columns (`duration_flicks`, credit balances) are parsed explicitly from string to safe `int53` `number` at the Drizzle boundary:
   - `users`, `sessions` (hashed revocable refresh tokens), `workspaces`, `brand_kits` (`id`, `owner_id`, `fonts_json`, `palette_json`, `logo_r2_key`, `caption_preset_json` — `P0`; uploaded logos strictly MIME/size-validated & rasterized to `PNG`/`WebP`, never served as inline SVG, with R2 `CORP: cross-origin`), `recipes` (`slug PK`, `owner_id`, `preset_json`, `is_public` — `P0`), plus `workspace_members` (RBAC seats) & `review_links` (read-only timestamped client comments — `P1`)
   - `projects` (`id`, `owner_id`, `workspace_id`, `timeline_rev BIGINT`, `doc_hash BYTEA`, `fps_num`, `fps_den`, `width`, `height`, `color_space` default `'rec709'`, `audio_sample_rate` default `48000`)
   - `project_tx_log` (`project_id`, `rev`, `tx_id UUID UNIQUE`, `ops_cbor`, `provenance_json`, `created_at`)
   - `project_assets` (`id PK`, `project_id`, `owner_id`, `sha256`, `r2_key`, `media_type`, `duration_flicks BIGINT`, `master_w`, `master_h`, `UNIQUE(owner_id, project_id, sha256)`) — tenant-scoped & refcounted so cross-tenant hash-oracle leaks, IDOR reads, and GDPR deletion conflicts are impossible
   - `user_wallets` (`user_id PK`, `available BIGINT CHECK (available >= 0)`, `reserved BIGINT CHECK (reserved >= 0)`) — updated atomically with `credit_ledger` inside `PL/pgSQL` functions to block concurrent double-spend
   - `ai_jobs` (`id`, `project_id`, `owner_id`, `workspace_id`, `fingerprint_sha256`, `status`, `lease_until`, `reservation_id`) — fingerprint dedup cache strictly scoped per `(owner_id, workspace_id)` (zero cross-tenant oracle)
   - `credit_ledger` (`id`, `user_id`, `provider`, `provider_tx_id`, `delta_credits BIGINT`, `status` enum `pending|reserved|settled|released|refunded`, `created_at`, `UNIQUE(provider, provider_tx_id)`) — internal wallet ops use deterministic keys (`provider = 'internal'`, `provider_tx_id = '<job_id>:reserve|settle|release'`)
   - `published_videos`, `channel_priors`.
4. **Optimistic CAS & `clip_id` Operational Rebase (`REQ-DATA-04`, `P0`):** On HTTP `409 Conflict`, clients fetch remote `tx_log` deltas since `expected_rev`, replay non-conflicting local ops strictly by **`clip_id`** (never stale cached timestamps), and re-evaluate Eq. (3) ripple afterward (showing a 2-way diff on identical-clip edits) — never silently discarding user work.
5. **Forward-Compatible Envelopes (`REQ-DATA-05`, `P0`):** Every WAL record carries `schema_ver` with unknown-field preservation in CBOR maps, avoiding client storage migration sprawl.

### 4.6 Zero-Trust Security & Financial Invariants (`REQ-SEC`)
| ID | Invariant | Normative Requirement (`shall`) | Defect Eliminated |
| :--- | :--- | :--- | :--- |
| `REQ-SEC-01` | **Default-Deny Auth & RBAC** | Central edge middleware shall enforce authenticated sessions and `owner_id == auth.sub` (`P0`) or `workspace_member(workspace_id, auth.sub, role)` (`P1`) on every `/api/*` route outside an explicit public allowlist (including rate-limited public-fields-only `GET /api/recipes/:slug` in `P0` and token-scoped read-only `GET /api/review/:token` in `P1`). | 6+ unauthenticated routes in `studio` & cross-tenant RBAC leaks. |
| `REQ-SEC-02` | **Cookie Sessions** | Auth shall use `httpOnly; Secure; SameSite=Lax` cookies ($\le 15\text{ min}$ access TTL) + DB-revocable rotating refresh tokens; zero tokens in `localStorage`. | XSS-exposed `localStorage` JWT & 7-day non-revocable tokens. |
| `REQ-SEC-03` | **Direct R2 & Allowlisted Egress** | First-party media shall stream directly from presigned R2 (`CORP: cross-origin`). Cloudflare Workers `src/egress/` shall allow **strictly allowlisted trusted HTTPS stock/provider hostnames** with literal-IP rejection, `redirect: 'manual'`, and size/MIME caps (never arbitrary user URLs; any future arbitrary URL fetch must run on a dedicated socket-DNS-pinned Node/Rust service). | Arbitrary S3 read, DNS-rebinding TOCTOU on Workers, blind SSRF redirect, `//evil.com` open redirect. |
| `REQ-SEC-04` | **Hard-Nav COOP/COEP & CSP** | Every HTML route shall emit strict CSP (zero `'unsafe-inline'`/`'unsafe-eval'`): build-time script hashes for static pages and per-request nonces for dynamic/error/Studio pages, plus `Cache-Control: private, no-cache` for Studio and `private, no-store` for auth/app/admin (ADR-0013). Separate Next route-group root layouts shall enforce `/studio/*` (`COOP: same-origin` + `COEP: require-corp` + `CORP: same-origin`) vs. `/auth/*` & `/billing/*` (`COOP: same-origin-allow-popups` with full-page redirect OAuth & hosted Stripe Checkout); read-only `/wasm`/`_next/static` assets carry COEP/CORP. Transitions across boundaries **shall trigger hard navigation (`window.location.assign` / plain document links)**; all `/studio/*` subresources shall pass Playwright `CORP`/`CORS` audits. | SPA `pushState` retaining `crossOriginIsolated === false`, stale cached COOP headers, Stripe iframe `COEP` friction & OAuth popup breakage. |
| `REQ-SEC-05` | **Sandbox Isolation** | QuickJS/V8 sandboxes shall receive zero raw API keys, cookies, DOM refs, or arbitrary sockets; `tx.generate()` is declarative-only until host authorization. | Prompt-injection spend & secret exfiltration. |
| `REQ-SEC-06` | **OAuth & Webhooks** | OAuth callbacks shall pin redirects strictly to server `APP_ORIGIN` (never `x-forwarded-host`) and encrypt tokens via versioned `AES-256-GCM`; webhooks shall verify HMAC-SHA256 with `timingSafeEqual`. | YouTube OAuth host poisoning & unsigned webhook spoofing. |
| `REQ-SEC-07` | **Atomic `PL/pgSQL` Ledger** | Billing webhooks & credit reservations shall execute inside single-statement PostgreSQL `PL/pgSQL` functions (`READ COMMITTED` + `SELECT ... FOR UPDATE`) invoked over Neon HTTP, atomically verifying exact `(amount, currency, billing_period)`, enforcing `UNIQUE(provider, provider_tx_id)` + `CHECK (available >= 0)`, and updating `user_wallets` + `credit_ledger` together with zero PAN/PII logs. | Neon HTTP interactive-Tx break, `PL/pgSQL` isolation error, Paymob TOCTOU double-credit, concurrent spend overdraft & PAN logs. |
| `REQ-SEC-08` | **Payload & Supply** | Control JSON routes shall reject bodies $> 256\text{ KiB}$ (`413`); package manager shall enforce 7-day release quarantine (`minimumReleaseAge = 604800`) and single-lockfile CI parity. | 5–6 MB base64 DoS & lockfile drift. |

---

## 5. Modular Repository Structure & Full Dev Stack

To prevent the 225,766-LOC monolith accretion, Node-in-browser leaks, and dual-lockfile drift audited in `youssef1892004/studio`, Muejam Studio enforces a flat, acyclic monorepo with a **hard 400-LOC per-file soft ceiling**, automated boundary linting, and strictly tiered (`P0 / P1 / P2`) package creation.

### 5.1 Modular Monorepo Directory Layout

```text
muejam/
├── .prototools                      # Pinned runtimes: node 24.x, bun 1.3.x, rust >= 1.88
├── bunfig.toml                      # minimumReleaseAge = 604800 (7-day npm supply-chain quarantine)
├── turbo.json                       # Task graph & deterministic build caching
├── Cargo.toml                       # Rust workspace (resolver = "3": muejam-kernel + lazy muejam-text)
├── package.json                     # Single workspace root & single lockfile (bun.lock)
│
├── apps/                            # Deployable entrypoints ONLY (thin wiring, zero core math)
│   ├── web/                         # [P0] Next.js 16 App Router + React 19 + Tailwind 4 + OpenNext Cloudflare (ADR-0013; legacy Vite removed T-072)
│   │   ├── src/app/                 # Next App Router route groups (site/auth/app/studio) + proxy.ts CSP/COOP/COEP + hard nav
│   │   ├── src/workers/             # 5 dedicated shims: kernel, media, sandbox, storage, asr
│   │   └── src/features/            # Feature-sliced UI (timeline-canvas, viewport, inspector, diff)
│   ├── edge-api/                    # [P0] Cloudflare Workers + Hono + Neon HTTP + PL/pgSQL atomic ledger
│   │   ├── src/middleware/          # Central auth, ownership guard, 256 KiB cap (HTML CSP/COOP owned by apps/web proxy per ADR-0013)
│   │   ├── src/routes/              # projects, media-promotion, billing-webhooks, ai-proxy
│   │   └── src/egress/              # Allowlist-only stock HTTPS proxy (redirect:manual, no arbitrary URLs)
│   └── render-worker/               # [P1] Headless Cloud Render Service (Rust wgpu + NVENC/FFmpeg mux)
│
├── crates/                          # Pure-compute Rust compiled to WASM
│   ├── muejam-kernel/               # [P0] <= 250 KB gz compute-only WASM (no font/GPU blobs)
│   │   ├── src/time.rs              # Flicks i64/int53 arithmetic & SMPTE formatting
│   │   ├── src/store.rs             # Immutable snapshots (O(1) undo), commit BLAKE3 hash, WAL CBOR
│   │   ├── src/index.rs             # Dirty-track flat sorted interval index (O(log N + k))
│   │   ├── src/ripple.rs            # Ordered magnetic-sequence ripple + content-locked source_pts anchors
│   │   ├── src/verifier.rs          # Stage 1 Hard Invariants (<10 ms)
│   │   └── src/reframe.rs           # [P1] Quadrature-normalized convex L1 + DP camera path solver
│   └── muejam-text/                 # [P0] Lazy WASM <= 500 KB gz (HarfRust + Swash/MSDF + RGBA bitmap emoji;
│                                    #      COLRv1 [P1], unicode-bidi RTL [P2])
│
├── packages/                        # Shared strictly-bounded TypeScript libraries
│   ├── sdk/                         # [P0] Unified @muejam/sdk (types, TX builders, discover() manifest)
│   ├── media-engine/                # [P0] Mediabunny demux/mux, DPB/AudioData-safe WebCodecs + queue backpressure,
│   │                                #      WGSL graph, JFA+1, lazy muejam-text, chunked ducking -> stereo SAB
│   ├── sandbox/                     # [P0] ts-blank-space (~5 KB), @jitl/quickjs-ng-wasmfile-*, CF V8 adapter,
│   │                                #      pure GenerateIntent firewall & capability manifest checks
│   ├── storage/                     # [P0] OPFS SyncAccessHandle WAL, short-GOP proxy gen, peak mipmaps,
│   │                                #      LocalOnly->CloudBacked promotion, clip_id 409 operational rebase
│   ├── ai/                          # [P0/P1] Stateless provider adapters (ILLM, ITTS, IGenMedia),
│   │                                #      isolated Parakeet TDT 0.6B WebGPU worker, Stage 2 critic [P1]
│   ├── db/                          # [P0] Drizzle ORM normalized Postgres schema, PL/pgSQL ledger functions
│   ├── ui/                          # [P0] Accessible OKLCH primitives (Base UI + Tailwind v4, zero business logic)
│   └── config/                      # [P0] Shared tsconfig, Biome/ESLint boundary rules, Vitest config
│
├── tests/                           # Cross-package integration & CI verification gates
│   ├── e2e/                         # Playwright WebGPU playback (60fps / 0 re-renders), handle-leak, COOP
│   ├── bench/                       # Mediabunny/WebCodecs export SLA, 1,000-seek scrub, QuickJS token gate
│   └── security/                    # Automated SSRF/IDOR DAST, prompt-injection spend test, webhook race
└── docs/                            # SRS (v1.2.2), GTM & Unit Economics, ADRs
```

### 5.2 Strict Acyclic Dependency Boundaries (CI-Enforced)
1. **Zero Upward or Cross-App Imports:** `packages/*` and `crates/*` **never** import from `apps/*`. `apps/web` **never** imports `packages/db` or server secrets (enforced via Biome `no-restricted-imports` + Next/OpenNext server-only boundaries; legacy Vite guard removed in T-072).
2. **UI Isolation Rule:** `apps/web/src/features/*` reads playback clock exclusively from the shared `Atomics` playhead buffer and dispatches edits only via `packages/sdk` `Transaction`s — never mutating timeline arrays or holding `currentTime` in React `useState`.
3. **Zero Committed Media/WASM Binaries:** Git pre-commit + CI rejects committed `.wasm`, `.mp4`, `.mov`, or `.onnx` blobs $> 500\text{ KiB}$. Compiled `muejam-kernel` WASM, lazy `muejam-text` WASM, bundled fonts/emoji atlases, and ASR model weights are fetched from versioned R2 release artifacts with SHA-256 verification.

### 5.3 Complete Pinned Development Stack

| Layer | Adopted Technology | Concrete Role & Why Selected Over Alternatives | Tier |
| :--- | :--- | :--- | :-: |
| **Toolchain & Monorepo** | **Bun 1.3** + **Turborepo** + **`proto`** + **Biome** | Single lockfile, 7-day npm quarantine (`bunfig.toml`), fast task caching, unified lint/format (replaces broken dual ESLint/Prettier). | **P0** |
| **Frontend Shell** | **Next.js 16 App Router** + **React 19** + **Tailwind v4** + **Base UI** + **OpenNext Cloudflare** + **Zustand** | Server Components for public/auth/workspace data, isolated Studio route group, strict hash/nonce CSP and Cloudflare Worker proxy per `ADR-0013`; Zustand strictly for non-playback UI state. Legacy Vite/dual-HTML stack retained only until `T-072`. | **P0** |
| **Timeline Kernel & Text** | **Rust `>= 1.88`** (`wasm-bindgen`, `ciborium`, `blake3`, `proptest`, `criterion`) · Separate lazy **`crates/muejam-text`** ($\le 500\text{ KB}$ gz: **HarfRust** + Swash/MSDF + RGBA bitmap emoji; `COLRv1` `P1`; `unicode-bidi` `P2`) | Keeps `muejam-kernel` strictly compute-only $\le 250\text{ KB}$ gz while giving deterministic cross-OS text & safe `P0` schedule. | **P0** |
| **Media & Graphics** | **Mediabunny** + **WebCodecs** + **WebGPU (WGSL)** + **AudioWorklet** | `queue.submit()` before `VideoFrame.close()`, immediate `AudioData.close()`, `encodeQueueSize` gating, Media-Worker ducking $\rightarrow$ stereo SAB ring. | **P0** |
| **Code Mode Sandbox** | **`ts-blank-space` (~5 KB gz)** + **`@jitl/quickjs-ng-wasmfile-*`** (patched past `CVE-2026-1145`) · **CF Dynamic Workers** | Pins `quickjs-ng` build (not default Bellard QuickJS); ~5 KB TS stripper preserves stack lines; 32 MiB WASM boundary locally; V8 Isolates on cloud. | **P0** |
| **Local Storage** | **Browser OPFS** (`createSyncAccessHandle`) + **CBOR WAL** | Dedicated Storage Worker keeps OPFS locks safe from ASR worker teardown; stores WAL, throttled short-GOP proxies, peak mipmaps, semantic JSON. | **P0** |
| **Edge API, DB & Object Store** | **CF Workers + Hono** · **Postgres 17 (Neon HTTP Driver + `PL/pgSQL` Ledger Functions)** + **Drizzle ORM** · **Cloudflare R2** · **Upstash Redis** | Zero-egress R2 (`CORP`); single-statement `PL/pgSQL` functions give atomic `FOR UPDATE` + `user_wallets` over stateless Neon HTTP; `BIGINT`→`int53` parsing. | **P0** |
| **Auth & Billing** | **Better Auth** (`httpOnly` rotating cookies) + **Same-Origin Hono API** + **EGP Billing/Checkout** | Route-group root layouts + `proxy.ts` CSP/COOP/COEP/CORP + hard document navigation preserve Studio isolation while keeping OAuth/payment redirects working (`ADR-0013`); zero `localStorage` JWTs. | **P0** |
| **AI & Local ASR** | **`parakeet.js` (ONNX WebGPU)** + **Vercel AI SDK** (stateless adapters: Claude / OpenAI / DeepSeek / ElevenLabs / Fal) | Dedicated ASR Worker with $\le 2\text{ s}$ GPU teardown; zero model lock-in; Code Mode cuts prompt overhead 98.7–99.9%. | **P0** |
| **Cloud Render & Plugins** | **Rust `wgpu` + NVENC/FFmpeg mux** (Fly.io/Modal GPU) · **Naga/Tint WGSL verifier** | Shares WGSL natively in Rust without building C++ Chromium Dawn (`P1`, pre-encode RGBA $\text{SSIM} \ge 0.995$); static bounded-loop WGSL check (`P2`). | **P1/P2** |
| **Testing & Observability** | **Vitest** + **Playwright (WebGPU)** + **`cargo test`/proptest** + **Sentry + OpenTelemetry + PostHog** | Enforces 60 fps / 0 re-renders, 0 leaked handles, 100k undo invariants, SSRF/IDOR DAST, and prompt-injection spend tests in GitHub Actions. | **P0** |

---

## 6. Architectural Decision Records (Canonical Index)

Full context, rejected alternatives, quantitative rationale, and verification gates for `ADR-0001` through `ADR-0008` are maintained canonically in [`docs/adr/`](../adr/README.md):

| ID | Decision Summary | Canonical Record |
| :--- | :--- | :--- |
| **`ADR-0001`** | Flicks (`705.6 MHz` `i64` / `int53` JS wire) | [`docs/adr/0001-flicks-timebase-and-int53-wire.md`](../adr/0001-flicks-timebase-and-int53-wire.md) |
| **`ADR-0002`** | WebCodecs + WebGPU + Mediabunny + Tiny Rust Compute Kernel | [`docs/adr/0002-webcodecs-webgpu-mediabunny-tiny-rust.md`](../adr/0002-webcodecs-webgpu-mediabunny-tiny-rust.md) |
| **`ADR-0003`** | Immutable Snapshots (`O(1)` undo) + Dirty-Track Flat Sorted Index | [`docs/adr/0003-immutable-snapshots-and-dirty-track-index.md`](../adr/0003-immutable-snapshots-and-dirty-track-index.md) |
| **`ADR-0004`** | Main-Thread `AudioContext` + Media-Worker Ducking + `submit()` → `close()` | [`docs/adr/0004-main-audiocontext-worker-ducking-and-dpb-disposal.md`](../adr/0004-main-audiocontext-worker-ducking-and-dpb-disposal.md) |
| **`ADR-0005`** | Cloudflare Code Mode + `ts-blank-space` + `@jitl/quickjs-ng` + `PL/pgSQL` Wallet | [`docs/adr/0005-code-mode-quickjs-ng-and-plpgsql-wallet.md`](../adr/0005-code-mode-quickjs-ng-and-plpgsql-wallet.md) |
| **`ADR-0006`** | Separate Lazy `crates/muejam-text` (`<= 500 KB`) + Pre-Encode RGBA Parity | [`docs/adr/0006-lazy-text-wasm-and-preencode-rgba-parity.md`](../adr/0006-lazy-text-wasm-and-preencode-rgba-parity.md) |
| **`ADR-0007`** | Two-Stage Editorial Verifier (`P0` Deterministic + `P1` Perceptual) | [`docs/adr/0007-two-stage-editorial-verifier.md`](../adr/0007-two-stage-editorial-verifier.md) |
| **`ADR-0008`** | Dual-HTML Hard-Nav COOP/COEP + Direct R2 (`CORP`) + Allowlist Egress | [`docs/adr/0008-dual-html-coop-direct-r2-and-allowlist-egress.md`](../adr/0008-dual-html-coop-direct-r2-and-allowlist-egress.md) |

---

## 7. Verification Matrix, Risks & Phased Roadmap

### 7.1 CI-Enforced Requirements Traceability & Proof Gates
| Req Group | Automated Harness | Objective Pass Criterion |
| :--- | :--- | :--- |
| `REQ-TIM-01..07` | Rust `proptest` + `criterion` WASM | `[P0]` 100k random edit sequences (incl. deletes, head trims, content-locked anchors & `clip_id` rebases) preserve canonical BLAKE3 undo equality; query $\le 0.05\text{ ms}$ @ $N = 10{,}000$; proxy swap drift $= 0.0\text{ px}$. |
| `REQ-MED-01..08` | Headless WebGPU golden-frame + DPB/handle auditor | `[P0]` 60 fps @ 0 React re-renders/s; **0 cached `VideoFrame`/`AudioData`**; `encodeQueueSize` bounded; $-14 \pm 0.5\text{ LUFS}$ ($-1\text{ dBTP}$ 4× oversampled export). `[P1]` Pre-encode RGBA browser vs. cloud $\text{SSIM} \ge 0.995$ (matched GPU backend). |
| `REQ-AGT-01..06` | Patched `@jitl/quickjs-ng`/V8 fuzz + prompt-injection spend test | `[P0]` 0 sandbox escapes/hangs; fixed SDK prompt $\le 1{,}000\text{ tokens}$; adversarial transcript triggers **0** unauthorized API calls; Stage 1 catches 100% injected faults. `[P1]` Stage 2 repair converges $K \le 2$. |
| `REQ-SEM-01..04` | ASR alignment + teardown + $L_1$ smoothness test | `[P0]` Word timestamp MAE $\le 40\text{ ms}$; `device.destroy()` + ASR Worker terminated $\le 2\text{ s}$ with 0 retained GPU buffer refs and intact OPFS locks. `[P1]` Zero $\Delta_1$ micro-jitter at 30 & 60 fps. |
| `REQ-SEC-01..08` | DAST/SSRF/IDOR pentest + `PL/pgSQL` wallet/webhook race | `[P0]` 100% 401/403 on cross-tenant/hash-oracle probes; 0 allowlist/redirect bypasses; 50 concurrent webhooks credit **once**; 20 concurrent jobs never overdraft `user_wallets`; Next route-group hard-nav + `proxy.ts` confirm `crossOriginIsolated === true` & `no-cache` on Studio (`ADR-0013`). |

### 7.2 Browser Feature-Detection & Risk Fallback Matrix
| Browser / Risk Scenario | Detection Signal | Deterministic Mitigation |
| :--- | :--- | :--- |
| **Missing WebCodecs `VideoEncoder` / H.264/AAC** (Firefox/Safari edge configs) | `VideoEncoder.isConfigSupported()` returns `false` | Local preview runs normally via WebCodecs decode/WebGPU; local export falls back to WebM (VP9/Opus) or routes to Cloud Render (`P1`); background H.264 proxy generation skips or uses cloud proxy. |
| **Long-GOP 4K / HEVC / 10-bit Smartphone Media** | Demuxer keyframe interval $> 60$ or width $> 1920$ | Throttled GOP-yield background OPFS proxy (`720p H.264 GOP=15-30`); swaps seamlessly to master on export with $0.0\text{ px}$ transform drift. |
| **WebGPU + ASR Unified-Memory Pressure (8 GB Laptop)** | Dedicated ASR Worker lifecycle | ASR runs strictly on its own WebGPU device & worker (separate from OPFS locks) with explicit `.destroy()` $\le 2\text{ s}$ idle; OPFS model cache $\le 1.5\text{ GiB}$. |
| **`crossOriginIsolated === false`** (embedded iframe / restricted host) | `self.crossOriginIsolated` check | Audio ring falls back to `MessagePort` chunk streaming; playhead falls back to `rAF` timestamp interpolation; warning badge shown. |
| **OPFS Quota Pressure** | `navigator.storage.estimate()` $< 2\text{ GiB}$ free | LRU eviction of regenerable proxies/peaks first; seamless R2 Range streaming for `CloudBacked` assets. |

### 7.3 Realistic Three-Tier Delivery Roadmap (Synced to `GTM v1.0.1`)
- **Tier `P0` (Weeks 1–12 / M1–M3, Launches M4 — MVP Core):** Rust/WASM kernel + OPFS WAL + Short-GOP Proxies (Wks 1–4) $\rightarrow$ Media Worker + Main-Thread AudioWorklet stereo SAB + lazy `muejam-text` Captions + `JFA+1` + optional HDR toggle + Thin React UI (Wks 5–8) $\rightarrow$ Code Mode (`@muejam/sdk` + `ts-blank-space` + `@jitl/quickjs-ng` + Pure `GenerateIntent` + Visual Diff) + Public JSON Recipes (`muejam.com/r/<slug>`) & Brand Kits + Isolated Parakeet ASR + Stage 1 Hard Verifier + Dual-HTML COOP Auth/R2/`PL/pgSQL` Stripe Ledger (Wks 9–12).
- **Tier `P1` (Weeks 13–20 / M4–M5, Ships M6 — Agent Craft, Cloud & Teams):** Stage 2 Perceptual Critic + Prompt-to-Timeline Director + Rate-Normalized $L_1$ Auto-Reframe + Cloud Headless Render Farm (Rust `wgpu` + NVENC, matched-backend RGBA $\text{SSIM} \ge 0.995$) + Shared Team Workspaces (`workspace_members` RBAC) & Timestamped Review Links (`review_links`) + Curved WSOLA Speed Ramps & `COLRv1` Emoji + Scripting Tab + OTIO Interchange + Optional CrisperWhisper pass.
- **Tier `P2` (Weeks 21+ / M6+, Ships M8+ — Ecosystem & Loop):** Plugin Sandbox + Static Naga/Tint WGSL Checker + Headless Batch CLI + YouTube Direct Publish & Excess-Decay Retention Loop + Arabic/MENA RTL UI (`unicode-bidi` + HarfRust) & Paymob Adapter.

---

## 8. References

1. **ISO/IEC/IEEE 29148:2018**, *Systems and software engineering — Life cycle processes — Requirements engineering* (Clause 5 & Clause 9.6).
2. **Varda, K. & Pai, S.** (Sept 2025), *"Code Mode: The better way to use MCP"*; **Carey, M.** (Feb 2026), *"Code Mode: Give agents an entire API in 1,000 tokens"*, Cloudflare Engineering Blog (2,594 endpoints: 1.17M $\rightarrow$ ~1,000 tokens).
3. **Anthropic Engineering** (Nov 2025–2026), *"Code execution with MCP: Building more efficient agents"* & *"Programmatic Tool Calling"* (150k $\rightarrow$ ~2k tokens / 98.7% cut; 75-tool benchmark $-38\%$; $<10$-tool boundary).
4. **Gupta, G., Arora, N. & Kalyan, T.** (Sept 2026), *"Timeline-Bench: Evaluating Agents on Realistic Video-Editing Tasks, from Raw Footage to Final Cut"*, `arXiv:2609.35143` (verified: 56 tasks; 14.0% mean / 26.8% top resolution; 83.5% human preference gap).
5. **Zhou, H., Huang, L., Wang, J. et al.** (June 2026), *"VideoAgent: All-in-One Framework for Video Understanding and Editing"*, `arXiv:2606.23327`; **Wang et al.** (2024), *"LAVE: LLM-Powered Agent Assistance and Language Augmentation for Video Editing"*.
6. **ITU-R BS.1770-4** & **EBU R128**, *Algorithms to measure audio programme loudness and true-peak audio level*; **Giannoulis, D., Massberg, M. & Reiss, J. D.** (2012), *"Digital Dynamic Range Compressor Design—A Tutorial and Analysis"*, *JAES* 60(6) (decoupled linear envelope & quadratic soft-knee equations).
7. **Grundmann, M., Kwatra, V. & Essa, I.** (CVPR), *"Auto-Directed Video Stabilization with Robust L1 Optimal Camera Paths"*; **Google Research AutoFlip**; **Rong, G. & Tan, T.-S.** (ACM I3D 2006), *"Jump Flooding in GPU with Applications to Voronoi Diagram and Distance Transform"* (`JFA+1`).
8. **Meta Flicks Specification** ($\Phi = 705{,}600{,}000\text{ Hz}$) & **ASWF OpenTimelineIO (OTIO)**.
9. **W3C WebGPU, WebCodecs & Web Audio Specifications**; **Mediabunny Benchmarks** (`mediabunny.dev`, 691 MiB 1080p H.264 on Ryzen 7600X / RTX 4070: metadata extraction 862 vs. 1.83 ops/s, 320×180 WebM downscale 804 vs. 12.0 fps vs. `ffmpeg.wasm`); **NVIDIA Parakeet TDT 0.6B (`parakeet.js`)**; **CrisperWhisper**.
10. **Primary Repository Audits:** `youssef1892004/studio` (`main`, Dec 2026, 225,766 LOC) & `OpenCut-app/OpenCut` (`e6680107`, Sept 2026, 7,918 LOC) + `OpenCut-app/opencut-classic` v0.3.0.
