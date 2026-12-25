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
  labels?: { readonly video: string; readonly audio: string; readonly captions: string },
): Map<string, string> {
  const counters: NameCounters = { overlay: 2, audio: 1, caption: 1 };
  const map = new Map<string, string>();
  for (const track of tracks) {
    let name = nameForTrack(track, counters);
    if (labels !== undefined) {
      name = name
        .replace(/^Video (\d+)$/, `${labels.video} $1`)
        .replace(/^Audio (\d+)$/, `${labels.audio} $1`)
        .replace(/^Captions (\d+)$/, `${labels.captions} $1`);
    }
    map.set(track.trackId, name);
  }
  return map;
}
