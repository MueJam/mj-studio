# ADR-0004: Main-Thread `AudioContext` + Media-Worker Ducking + `submit()` Before `close()`

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-MED-01`, `REQ-MED-02`, `REQ-MED-03`, `REQ-MED-06`, `REQ-MED-07`, `REQ-PERF-05`, `T-013..T-018`, `T-019`

## Context
Browser platforms impose four hard constraints: (1) `AudioContext` and `AudioWorklet` cannot be constructed inside Dedicated Web Workers; (2) hardware decoders (NVDEC/VideoToolbox/MediaCodec) expose tiny Decoded Picture Buffers (~8–16 surfaces), stalling `VideoDecoder` if `VideoFrame`s are cached; (3) decoding whole 1-hour 48 kHz stereo PCM into RAM allocates `1.29 GiB`; and (4) terminating the WebGPU ASR worker to free GPU memory drops active OPFS `SyncAccessHandle` locks if Storage and ASR share a worker.

## Decision
Enforce a strict **7-Context Browser Isolation Model**:
1. Main Window Thread instantiates `AudioContext`; `AudioWorkletProcessor` runs zero-alloc on the OS real-time audio thread, consuming **one pre-ducked stereo SAB ring** and publishing an atomic sample counter (slaving Media Worker video PTS within $\pm 15\text{ ms}$ with `0` React root re-renders/s).
2. Media Worker runs rolling 2–4s chunk audio decode, Eq. (4) lookahead soft-knee ducking, and WebGPU compositing, strictly calling `device.queue.submit()` **before** `frame.close()` and `audioData.close()` immediately after `copyTo()`, gated by `encodeQueueSize` (`Video > 6`, `Audio > 8`).
3. Storage Worker (persistent OPFS locks) and ASR Inference Worker (`<= 2 s` GPU teardown) execute in **separate workers**.

## Alternatives Rejected
- **Worker `AudioWorklet` / Multi-stem worklet SAB:** Platform impossible / adds cross-thread lookahead jitter to the real-time audio thread.
- **Cached `VideoFrame` pool / Resident PCM decode:** Deadlocks hardware DPB and OOMs tabs on long podcasts.

## Consequences & Verification
- **Tradeoff / Mitigation:** Requires `crossOriginIsolated` (`SAB`) on `/studio/*` → dual-HTML hard-nav COOP/COEP (`ADR-0008`) with automatic `MessagePort` fallback when non-isolated.
- **Verification Gate (`T-013..T-019`):** Playwright handle-tracker confirming `0` cached/leaked `VideoFrame` & `AudioData` handles, `0` React root re-renders/s @ 60fps, and intact OPFS locks across ASR teardown.
