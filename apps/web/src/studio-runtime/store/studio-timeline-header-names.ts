import type { TimelineTrackView } from "../timeline/types";

interface NameCounters {
  overlay: number;
  audio: number;
  caption: number;
}

function numberedName(label: string, generic: string, number: number): string {
  const escaped = generic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return label === generic || new RegExp(`^${escaped} \\d+$`).test(label)
    ? `${generic} ${number}`
    : label;
}

function overlayName(label: string, number: number): string {
  return label === "Overlay" || /^Video \d+$/.test(label) ? `Video ${number}` : label;
}

function nameForTrack(track: TimelineTrackView, counters: NameCounters): string {
  if (track.kind === "main") return track.label === "Main" ? "Video 1" : track.label;
  const numberKey = track.kind === "overlay" ? "overlay" : track.kind;
  const number = counters[numberKey];
  counters[numberKey] += 1;
  if (track.kind === "overlay") return overlayName(track.label, number);
  return numberedName(track.label, track.kind === "audio" ? "Audio" : "Captions", number);
}

/** Stable numbered layer names: Video 1..N, Audio 1..N, Captions 1..N (custom labels kept). */
export function computeTrackDisplayNames(
  tracks: readonly TimelineTrackView[],
): Map<string, string> {
  const counters: NameCounters = { overlay: 2, audio: 1, caption: 1 };
  return new Map(tracks.map((track) => [track.trackId, nameForTrack(track, counters)]));
}
