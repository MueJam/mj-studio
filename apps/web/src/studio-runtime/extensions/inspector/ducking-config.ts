import type { TimelineTransformView } from "../../timeline/types";

// Mirrors @muejam/media-engine/audio-dsp defaults without pulling mediabunny into eager /studio.
const DEFAULT_DUCKING_LOOKAHEAD_MS = 80;
const DEFAULT_DUCKING_ATTACK_MS = 15;
const DEFAULT_DUCKING_RELEASE_MS = 250;

export interface AudioDuckingConfig {
  readonly enabled: boolean;
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly attackMs: number;
  readonly releaseMs: number;
  readonly lookaheadMs: number;
}

export const DEFAULT_AUDIO_DUCKING: AudioDuckingConfig = {
  enabled: true,
  thresholdDb: -24,
  ratio: 4,
  attackMs: DEFAULT_DUCKING_ATTACK_MS,
  releaseMs: DEFAULT_DUCKING_RELEASE_MS,
  lookaheadMs: DEFAULT_DUCKING_LOOKAHEAD_MS,
};

export function clampAudioDucking(next: Partial<AudioDuckingConfig>): AudioDuckingConfig {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number): number =>
    value !== undefined && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return {
    enabled: next.enabled ?? DEFAULT_AUDIO_DUCKING.enabled,
    thresholdDb: clamp(next.thresholdDb, DEFAULT_AUDIO_DUCKING.thresholdDb, -60, 0),
    ratio: clamp(next.ratio, DEFAULT_AUDIO_DUCKING.ratio, 1, 20),
    attackMs: clamp(next.attackMs, DEFAULT_AUDIO_DUCKING.attackMs, 1, 250),
    releaseMs: clamp(next.releaseMs, DEFAULT_AUDIO_DUCKING.releaseMs, 10, 2_000),
    lookaheadMs: clamp(next.lookaheadMs, DEFAULT_AUDIO_DUCKING.lookaheadMs, 0, 200),
  };
}

export function clampTransform(next: TimelineTransformView): TimelineTransformView {
  const clamp = (v: number, min: number, max: number, fallback: number): number =>
    Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    ...next,
    positionNorm: {
      xNorm: clamp(next.positionNorm.xNorm, -1, 2, 0.5),
      yNorm: clamp(next.positionNorm.yNorm, -1, 2, 0.5),
    },
    scale: {
      x: clamp(next.scale.x, 0.1, 8, 1),
      y: clamp(next.scale.y, 0.1, 8, 1),
    },
    rotationRad: Number.isFinite(next.rotationRad) ? next.rotationRad : 0,
    opacityNorm: clamp(next.opacityNorm, 0, 1, 1),
  };
}
