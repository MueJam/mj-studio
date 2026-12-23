import type {
  AssetSummary,
  ExecuteMode,
  ICodeModeHost,
  SilenceSpan,
  TranscriptWord,
} from "@muejam/sdk";
import { utf8ByteLength } from "@muejam/sdk";
import { SandboxError } from "./errors";
import { MAX_READ_SNAPSHOT_BYTES } from "./limits";
import { type SandboxReadSnapshot, sandboxReadSnapshotSchema } from "./snapshot-schema";

function cloneArray<T>(values: readonly T[]): T[] {
  return Array.from(values);
}

function readWordsByAsset(
  host: ICodeModeHost,
  assets: readonly AssetSummary[],
): Record<string, TranscriptWord[]> {
  const result: Record<string, TranscriptWord[]> = {};
  for (const asset of assets) {
    result[asset.sha256] = cloneArray(host.semantic.getTranscriptWords(asset.sha256));
  }
  return result;
}

function readSilencesByAsset(
  host: ICodeModeHost,
  assets: readonly AssetSummary[],
): Record<string, SilenceSpan[]> {
  const result: Record<string, SilenceSpan[]> = {};
  for (const asset of assets) {
    result[asset.sha256] = cloneArray(host.semantic.getSilences(asset.sha256));
  }
  return result;
}

/** Validates untrusted read data into a strictly plain-JSON snapshot (unknown keys stripped). */
export function parseReadSnapshot(raw: unknown): SandboxReadSnapshot {
  const parsed = sandboxReadSnapshotSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SandboxError("invalid_request", "Sandbox read snapshot failed validation.");
  }
  return parsed.data as unknown as SandboxReadSnapshot;
}

/** Builds a bounded, schema-filtered, plain-JSON read snapshot from a host view. */
export function buildSandboxReadSnapshot(host: ICodeModeHost): SandboxReadSnapshot {
  if (host === null || typeof host !== "object") {
    throw new SandboxError("invalid_request", "Code Mode host is invalid.");
  }
  const summary = host.timeline.getSummary();
  const selection = host.timeline.getSelection();
  const playhead = host.timeline.getPlayheadFrame();
  const tracks = cloneArray(host.timeline.getTracks());
  const clips = cloneArray(host.timeline.getClips());
  const assets = cloneArray(host.timeline.getAssets());
  const raw = {
    mode: host.mode,
    timeline: { summary, selection, playhead, tracks, clips, assets },
    semantic: {
      words: cloneArray(host.semantic.getTranscriptWords()),
      silences: cloneArray(host.semantic.getSilences()),
      wordsByAsset: readWordsByAsset(host, assets),
      silencesByAsset: readSilencesByAsset(host, assets),
    },
  };
  return parseReadSnapshot(raw);
}

/** Serializes a validated snapshot as compact JSON and enforces the 256 KiB cap. */
export function stringifyReadSnapshot(snapshot: SandboxReadSnapshot): string {
  const parsed = parseReadSnapshot(snapshot);
  let json: string;
  try {
    json = JSON.stringify(parsed);
  } catch (error) {
    throw new SandboxError("invalid_request", "Sandbox read snapshot is not JSON serializable.", {
      cause: error,
    });
  }
  if (typeof json !== "string") {
    throw new SandboxError("invalid_request", "Sandbox read snapshot is not JSON serializable.");
  }
  const bytes = utf8ByteLength(json);
  if (bytes > MAX_READ_SNAPSHOT_BYTES) {
    throw new SandboxError(
      "limit_exceeded",
      `Sandbox read snapshot exceeds the ${MAX_READ_SNAPSHOT_BYTES} byte limit.`,
    );
  }
  return json;
}

/** Minimal deterministic snapshot used by engine warmup and tests. */
export function createEmptyReadSnapshot(mode: ExecuteMode = "dry_run"): SandboxReadSnapshot {
  return parseReadSnapshot({
    mode,
    timeline: {
      summary: {
        projectId: "warmup-project",
        revision: 0,
        widthPx: 1920,
        heightPx: 1080,
        fpsNum: 30,
        fpsDen: 1,
        colorSpace: "rec709",
        durationFlicks: 0,
        trackCount: 0,
        clipCount: 0,
      },
      selection: { selectedClipIds: [] },
      playhead: { playheadFlicks: 0, frameIndex: 0, fpsNum: 30, fpsDen: 1 },
      tracks: [],
      clips: [],
      assets: [],
    },
    semantic: {
      words: [],
      silences: [],
      wordsByAsset: {},
      silencesByAsset: {},
    },
  });
}
