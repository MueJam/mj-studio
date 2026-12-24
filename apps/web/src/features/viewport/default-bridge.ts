import {
  attachAudioSabControl,
  CONTROL_WORD_COUNT,
  createAudioSabRing,
  DEFAULT_SAMPLE_RATE_HZ,
  framesToFlicks,
  hasSharedArrayBufferSupport,
  type IAudioClockReader,
  PlaybackState,
  readMasterClockSnapshot,
  SabControlWord,
  writeSeqlockPair,
} from "@muejam/media-engine/audio-worklet";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineViewModel } from "../timeline/types";
import type { IStudioPlaybackBridge, StudioMediaBinItem } from "./types";

export const DEFAULT_BIN_ITEMS: readonly StudioMediaBinItem[] = [
  {
    id: "clip-intro",
    title: "A-Roll Intro",
    kind: "video",
    durationFlicks: 6 * FLICKS_PER_SECOND,
    fitMode: "cover",
    speedMultiplier: 1.0,
  },
  {
    id: "clip-broll",
    title: "Desk B-Roll",
    kind: "video",
    durationFlicks: 5 * FLICKS_PER_SECOND,
    fitMode: "contain",
    speedMultiplier: 1.0,
  },
  {
    id: "clip-music",
    title: "Ambient Bed",
    kind: "audio",
    durationFlicks: 11 * FLICKS_PER_SECOND,
    fitMode: "native",
    speedMultiplier: 1.0,
  },
];

export const DEFAULT_TIMELINE_MODEL: TimelineViewModel = {
  durationFlicks: 12 * FLICKS_PER_SECOND,
  fpsNum: 30,
  fpsDen: 1,
  tracks: [
    {
      trackId: "trk-overlay",
      kind: "overlay",
      label: "Video 2",
      items: [
        {
          id: "clip-ovl",
          kind: "clip",
          label: "Lower Third",
          startFlicks: 1 * FLICKS_PER_SECOND,
          durationFlicks: 3 * FLICKS_PER_SECOND,
        },
      ],
    },
    {
      trackId: "trk-main",
      kind: "main",
      label: "Video 1",
      items: [
        {
          id: "clip-intro",
          kind: "clip",
          label: "A-Roll Intro",
          startFlicks: 0,
          durationFlicks: 6 * FLICKS_PER_SECOND,
        },
        {
          id: "clip-broll",
          kind: "clip",
          label: "Desk B-Roll",
          startFlicks: 6 * FLICKS_PER_SECOND,
          durationFlicks: 5 * FLICKS_PER_SECOND,
        },
      ],
    },
    {
      trackId: "trk-audio",
      kind: "audio",
      label: "Audio",
      items: [
        {
          id: "clip-music",
          kind: "clip",
          label: "Ambient Bed",
          startFlicks: 0,
          durationFlicks: 11 * FLICKS_PER_SECOND,
          peaks: [0.3, 0.55, 0.4, 0.8, 0.65, 0.5, 0.7, 0.35, 0.6, 0.75, 0.45, 0.3],
        },
      ],
    },
    {
      trackId: "trk-caption",
      kind: "caption",
      label: "Captions",
      items: [
        {
          id: "clip-cap",
          kind: "clip",
          label: "Welcome back",
          startFlicks: 0,
          durationFlicks: 4 * FLICKS_PER_SECOND,
        },
      ],
    },
  ],
};

function writePlayheadFrame(ctrl: Int32Array, frame: number): void {
  writeSeqlockPair(
    ctrl,
    SabControlWord.PLAYHEAD_LO,
    SabControlWord.PLAYHEAD_HI,
    SabControlWord.PLAYHEAD_SEQ,
    Math.max(0, Math.floor(frame)),
  );
}

/** Creates a local SAB-backed clock bridge (`T-016` layout) for standalone/test studio boots. */
export function createLocalSabPlaybackBridge(
  durationFlicks: number = DEFAULT_TIMELINE_MODEL.durationFlicks,
): IStudioPlaybackBridge {
  const sampleRateHz = DEFAULT_SAMPLE_RATE_HZ;
  let maxDurationFlicks = Math.max(1, Math.floor(durationFlicks));
  let maxFrame = Math.max(0, Math.floor((maxDurationFlicks / FLICKS_PER_SECOND) * sampleRateHz));
  const useSab = hasSharedArrayBufferSupport();
  const sab = useSab ? createAudioSabRing({ sampleRateHz, capacityFrames: 4_096 }) : undefined;
  const control =
    sab !== undefined ? attachAudioSabControl(sab, { sampleRateHz, capacityFrames: 4_096 }) : null;
  const ctrlView = sab !== undefined ? new Int32Array(sab, 0, CONTROL_WORD_COUNT) : null;

  let playing = false;
  let fallbackFrame = 0;
  let epoch = 1;
  let lastTickMs = 0;
  let rafId: number | null = null;
  const playingListeners = new Set<(next: boolean) => void>();

  const setPlaying = (next: boolean): void => {
    if (playing === next) return;
    playing = next;
    control?.setPlaybackState(next ? PlaybackState.Playing : PlaybackState.Paused);
    if (next) startLoop();
    else stopLoop();
    for (const listener of playingListeners) listener(next);
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const startLoop = (): void => {
    if (rafId !== null || typeof requestAnimationFrame !== "function") return;
    lastTickMs = performance.now();
    const tick = (nowMs: number): void => {
      if (!playing) {
        rafId = null;
        return;
      }
      const deltaFrames = Math.max(0, Math.round(((nowMs - lastTickMs) / 1_000) * sampleRateHz));
      lastTickMs = nowMs;
      fallbackFrame = Math.min(maxFrame, fallbackFrame + deltaFrames);
      if (ctrlView !== null) {
        writePlayheadFrame(ctrlView, fallbackFrame);
      }
      if (fallbackFrame >= maxFrame) {
        setPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  };

  if (ctrlView !== null && control !== null) {
    epoch = control.setOriginAndBumpEpoch(0);
    Atomics.store(ctrlView, SabControlWord.PRODUCER_EPOCH, epoch);
    Atomics.store(ctrlView, SabControlWord.CONSUMER_EPOCH, epoch);
    writePlayheadFrame(ctrlView, 0);
  }

  const clockReader: IAudioClockReader = {
    clockMode: sab !== undefined ? "sab-atomic" : "raf-interpolated",
    sampleRateHz,
    getClockSnapshot: () => {
      if (ctrlView !== null) {
        return readMasterClockSnapshot(ctrlView, sampleRateHz, fallbackFrame, fallbackFrame);
      }
      return {
        rawPlayheadFrame: fallbackFrame,
        originFrame: 0,
        latencyFrames: 0,
        compensatedFrame: fallbackFrame,
        compensatedFlicks: framesToFlicks(fallbackFrame, sampleRateHz),
        epoch,
        synced: true,
        playbackState: playing ? PlaybackState.Playing : PlaybackState.Paused,
        underrunCount: 0,
        sampleRateHz,
      };
    },
    getPlayheadFlicks: () => clockReader.getClockSnapshot().compensatedFlicks,
  };

  return {
    clockReader,
    ...(sab !== undefined ? { sab } : {}),
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    togglePlay: () => setPlaying(!playing),
    isPlaying: () => playing,
    subscribePlaying: (listener) => {
      playingListeners.add(listener);
      return () => {
        playingListeners.delete(listener);
      };
    },
    seekToFlicks: (flicks: number) => {
      if (!Number.isFinite(flicks)) return;
      const clamped = Math.min(Math.max(0, flicks), maxDurationFlicks);
      const targetFrame = Math.min(
        maxFrame,
        Math.max(0, Math.round((clamped / FLICKS_PER_SECOND) * sampleRateHz)),
      );
      fallbackFrame = targetFrame;
      lastTickMs = typeof performance !== "undefined" ? performance.now() : 0;
      epoch += 1;
      if (ctrlView !== null && control !== null) {
        epoch = control.setOriginAndBumpEpoch(targetFrame);
        Atomics.store(ctrlView, SabControlWord.PRODUCER_EPOCH, epoch);
        Atomics.store(ctrlView, SabControlWord.CONSUMER_EPOCH, epoch);
        writePlayheadFrame(ctrlView, targetFrame);
      }
    },
    setDuration: (nextDurationFlicks: number) => {
      if (!Number.isFinite(nextDurationFlicks) || nextDurationFlicks <= 0) return;
      maxDurationFlicks = Math.max(1, Math.floor(nextDurationFlicks));
      maxFrame = Math.max(0, Math.floor((maxDurationFlicks / FLICKS_PER_SECOND) * sampleRateHz));
      if (fallbackFrame > maxFrame) {
        fallbackFrame = maxFrame;
        if (ctrlView !== null) writePlayheadFrame(ctrlView, fallbackFrame);
      }
    },
    dispose: () => {
      playing = false;
      playingListeners.clear();
      stopLoop();
    },
  };
}
