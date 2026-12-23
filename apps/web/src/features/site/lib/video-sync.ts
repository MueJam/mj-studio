import type { DemoClipId } from "../data/demo";
import type { ActivePlayback } from "./demo-machine";

export type VideoRefMap = Record<DemoClipId, HTMLVideoElement | null>;
type VideoRefs = { current: VideoRefMap };

const CLIP_IDS: readonly DemoClipId[] = ["bloom", "tide", "city"];
const SEEK_TOLERANCE_SEC = 0.18;

function seekVideo(video: HTMLVideoElement, sourceTimeSec: number): void {
  if (Math.abs(video.currentTime - sourceTimeSec) <= SEEK_TOLERANCE_SEC) return;
  try {
    video.currentTime = sourceTimeSec;
  } catch {
    // Metadata may still be loading; the next clock tick retries.
  }
}

function setVideoPlaying(video: HTMLVideoElement, isPlaying: boolean): void {
  if (isPlaying) {
    if (video.paused) video.play().catch(() => undefined);
    return;
  }
  if (!video.paused) video.pause();
}

/** Keep the pre-mounted clip elements in sync with the active playback clock. */
export function syncClipVideos(
  videoRefs: VideoRefs,
  active: ActivePlayback,
  isPlaying: boolean,
): void {
  const activeClipId = active.kind === "clip" ? active.clipId : null;
  for (const id of CLIP_IDS) {
    const video = videoRefs.current[id];
    if (!video) continue;
    if (active.kind === "clip" && id === activeClipId) {
      seekVideo(video, active.sourceTimeSec);
      setVideoPlaying(video, isPlaying);
    } else if (!video.paused) {
      video.pause();
    }
  }
}
