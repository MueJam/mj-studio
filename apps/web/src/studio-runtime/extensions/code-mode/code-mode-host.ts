// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AI planner/host adapter keeps fixtures co-located
import {
  type AssetSummary,
  assetSha256,
  type ClipSpec,
  clipId,
  durationFlicks,
  type ICodeModeHost,
  type MediaKind,
  nonNegativeFlicks,
  revisionNumber,
  trackId,
} from "@muejam/sdk";
import type { StudioMediaBinItem } from "../../stage/types";
import type { TimelineItemView, TimelineViewModel } from "../../timeline/types";

const SHA256_REGEX = /^[0-9a-f]{64}$/;
const ID_MAX = 128;

function safeId(value: string): string {
  return value.length > 0 && value.length <= ID_MAX ? value : value.slice(0, ID_MAX) || "clip";
}

export function buildCodeModeHost(args: {
  readonly projectId: string;
  readonly revision: number;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedClipIds: readonly string[];
  readonly getPlayheadFlicks: () => number;
}): ICodeModeHost {
  const { model } = args;
  const allClips: readonly (readonly [string, TimelineItemView])[] = model.tracks.flatMap((track) =>
    track.items.map((item) => [track.trackId, item] as const),
  );
  const mediaKind = (item: TimelineItemView, trackKind: string): MediaKind => {
    if (item.mediaKind === "video" || item.mediaKind === "image" || item.mediaKind === "audio") {
      return item.mediaKind;
    }
    if (item.mediaKind === "caption") return "caption";
    if (item.mediaKind === "vector") return "vector";
    if (item.mediaKind === "generator") return "generator";
    if (trackKind === "audio") return "audio";
    if (trackKind === "caption") return "caption";
    return "video";
  };
  const clipSpecs: readonly ClipSpec[] = allClips.map(([trackIdValue, item]) => {
    const track = model.tracks.find((candidate) => candidate.trackId === trackIdValue);
    return {
      clipId: clipId(safeId(item.id)),
      trackId: trackId(safeId(trackIdValue)),
      mediaKind: mediaKind(item, track?.kind ?? "main"),
      ...(item.assetId !== undefined && SHA256_REGEX.test(item.assetId)
        ? { assetSha256: assetSha256(item.assetId) }
        : {}),
      startFlicks: item.startFlicks,
      durationFlicks: durationFlicks(Math.max(1, item.durationFlicks)),
      sourceInFlicks: item.sourceInFlicks ?? 0,
      speedMultiplier: item.speedMultiplier ?? 1,
      ...(item.transform !== undefined ? { transform: item.transform } : {}),
      ...(item.anchor !== undefined ? { anchor: item.anchor } : {}),
      ...(item.gainLinear !== undefined ? { gainLinear: item.gainLinear } : {}),
      ...(item.captionText !== undefined ? { captionText: item.captionText } : {}),
    } as ClipSpec;
  });
  const assets: AssetSummary[] = [];
  for (const item of args.binItems) {
    if (item.assetId === undefined || !SHA256_REGEX.test(item.assetId)) continue;
    if (assets.some((asset) => asset.sha256 === item.assetId)) continue;
    assets.push({
      sha256: assetSha256(item.assetId),
      mediaKind: item.kind === "caption" ? "caption" : item.kind,
      durationFlicks: durationFlicks(Math.max(1, item.durationFlicks)),
      masterWidthPx: item.widthPx ?? 1920,
      masterHeightPx: item.heightPx ?? 1080,
      ...(item.kind === "audio" ? { sampleRateHz: 48_000 } : {}),
    });
  }
  return {
    mode: "dry_run",
    timeline: {
      getSummary: () => ({
        projectId: safeId(args.projectId),
        revision: revisionNumber(Math.max(0, Math.trunc(args.revision))),
        widthPx: model.widthPx ?? 1920,
        heightPx: model.heightPx ?? 1080,
        fpsNum: model.fpsNum,
        fpsDen: model.fpsDen,
        colorSpace: model.colorSpace ?? "rec709",
        durationFlicks: nonNegativeFlicks(Math.max(0, model.durationFlicks)),
        trackCount: model.tracks.length,
        clipCount: allClips.length,
      }),
      getSelection: () => ({
        selectedClipIds: args.selectedClipIds.map((id) => clipId(safeId(id))),
        ...(model.tracks[0] !== undefined
          ? { selectedTrackId: trackId(safeId(model.tracks[0].trackId)) }
          : {}),
      }),
      getPlayheadFrame: () => {
        const flicks = Math.max(0, Math.round(args.getPlayheadFlicks()));
        const fps = model.fpsNum / Math.max(1, model.fpsDen);
        return {
          playheadFlicks: nonNegativeFlicks(flicks),
          frameIndex: Math.floor(flicks / (705_600_000 / fps)),
          fpsNum: model.fpsNum,
          fpsDen: model.fpsDen,
        };
      },
      getTracks: () =>
        model.tracks.map((track) => ({
          trackId: trackId(safeId(track.trackId)),
          kind: track.kind,
          name: track.label,
          muted: track.muted ?? false,
          locked: track.locked ?? false,
          ...(track.hidden !== undefined ? { hidden: track.hidden } : {}),
          clipCount: track.items.length,
        })),
      getClips: (trackIdFilter?: string) =>
        trackIdFilter === undefined
          ? clipSpecs
          : clipSpecs.filter((clip) => clip.trackId === trackId(safeId(trackIdFilter))),
      getAssets: () => assets,
    },
    semantic: {
      getTranscriptWords: () => [],
      getSilences: () => [],
    },
  };
}
