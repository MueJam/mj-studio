# Shared TypeScript Library Rules (`packages/`)

Applies to `packages/{sdk,media-engine,sandbox,storage,ai,db,ui,config}`.

## Architecture & Import Boundaries
1. **Acyclic Imports:** Never import from `apps/*`. `packages/storage` must never import `packages/media-engine` (Media Engine writes proxies and peaks through `packages/storage`'s `IBlobStore` interface).
2. **Track Isolation in `packages/ai`:** Local WebGPU ASR lives strictly in `packages/ai/src/asr/**` (Track B); stateless LLM/TTS/Gen-Media adapters live strictly in `packages/ai/src/providers/**` (Track C).
3. **SOLID Interfaces:** All external providers (`ILLMProvider`, `ITTSProvider`, `IGenMediaProvider`, `IBillingAdapter`, `IBlobStore`) sit behind narrow TypeScript interfaces with zero hardcoded provider model IDs.

## Media Hot-Path DOD Rules (`packages/media-engine`, `packages/ai/src/asr`)
- **Zero-Alloc Audio Thread:** `AudioWorkletProcessor.process()` must perform strictly zero heap allocations; consume one pre-ducked stereo SAB ring and publish the atomic master sample clock.
- **Zero Per-Frame Buffer Churn:** Reuse staging `TypedArray`s, uniform buffers, and managed `GPUTexture` pools (`128/256/512 MiB` caps).
- **Hardware Handle Disposal:** Every `VideoFrame` executes `importExternalTexture()` → `device.queue.submit()` **strictly before** `frame.close()` in `try/finally`. Every `AudioData` calls `audioData.close()` immediately after `copyTo()`.
- **Export Backpressure:** Gate WebCodecs export loops on `encodeQueueSize` (`VideoEncoder > 6`, `AudioEncoder > 8` awaits `dequeue`). Never emit silent dummy AAC frames on errors.

## Tier 2 Pragmatic Power of 10
- Logic functions & hooks `<= 60` lines; source and test files `<= 400` LOC soft cap (`450` hard block). If preserving important invariants or tests would exceed the cap, extract cohesive helpers/adapters or split test files cleanly rather than deleting logic or assertions.
- Cognitive complexity `<= 10`; explicit upper bounds on every `while`, retry, and pagination loop.
- Validate all trust boundaries (Worker RPC, OPFS, HTTP, QuickJS output) with Zod schemas.
- `packages/sdk` enforces `erasableSyntaxOnly: true` for `ts-blank-space` compatibility and fixed `<= 1,000`-token `discover()` prompt budgets.
- **Dedicated Test Directory:** Place all Vitest unit specs under `packages/<pkg>/tests/<module>/*.test.ts` (never inline inside `src/`); keep `"include": ["src", "tests"]` in every `tsconfig.json`.
