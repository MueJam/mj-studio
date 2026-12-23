import {
  type AssetSummary,
  assetSha256,
  type ClipSpec,
  ColorSpaceId,
  clipId,
  createDeltaBundle,
  type DeltaBundle,
  durationFlicks,
  type ExecuteMode,
  estimateDefaultIntentCredits,
  GenerateIntentKind,
  type ICodeModeHost,
  MediaKind,
  nonNegativeFlicks,
  type PlayheadSnapshot,
  type ProjectSummary,
  revisionNumber,
  type SelectionSnapshot,
  type SilenceSpan,
  secondsToFlicks,
  TrackKind,
  type TrackSummary,
  TransactionActor,
  TransactionBuilder,
  type TranscriptWord,
  trackId,
  transactionId,
} from "@muejam/sdk";

export * from "./fake-kernel";
export * from "./fake-ports";

export const SENTINEL_SECRET = "HOST_SENTINEL_SECRET_VALUE_9f3a7c";
export const VIDEO_HASH = "a".repeat(64);
export const AUDIO_HASH = "b".repeat(64);

export interface HostFixtureOptions {
  readonly mode?: ExecuteMode;
  readonly revision?: number;
  readonly withSecrets?: boolean;
}

function makeSummary(revision: number, withSecrets: boolean): ProjectSummary {
  const base: ProjectSummary = {
    projectId: "project-fixture",
    revision: revisionNumber(revision),
    widthPx: 1920,
    heightPx: 1080,
    fpsNum: 30,
    fpsDen: 1,
    colorSpace: ColorSpaceId.Rec709,
    durationFlicks: nonNegativeFlicks(secondsToFlicks(10)),
    trackCount: 2,
    clipCount: 1,
  };
  if (!withSecrets) return base;
  return {
    ...base,
    apiKey: SENTINEL_SECRET,
    getLeak: () => SENTINEL_SECRET,
  } as unknown as ProjectSummary;
}

function makeSelection(): SelectionSnapshot {
  return {
    selectedClipIds: [clipId("clip-1")],
    selectedTrackId: trackId("main"),
    rangeStartFlicks: nonNegativeFlicks(0),
    rangeEndFlicks: nonNegativeFlicks(secondsToFlicks(5)),
  };
}

function makePlayhead(): PlayheadSnapshot {
  return {
    playheadFlicks: nonNegativeFlicks(secondsToFlicks(1)),
    frameIndex: 30,
    fpsNum: 30,
    fpsDen: 1,
  };
}

function makeTracks(): TrackSummary[] {
  return [
    {
      trackId: trackId("main"),
      kind: TrackKind.Main,
      name: "Main",
      muted: false,
      locked: false,
      clipCount: 1,
    },
    {
      trackId: trackId("audio-1"),
      kind: TrackKind.Audio,
      name: "Dialogue",
      muted: false,
      locked: false,
      clipCount: 0,
    },
  ];
}

function makeClips(withSecrets: boolean): ClipSpec[] {
  const base: ClipSpec = {
    clipId: clipId("clip-1"),
    trackId: trackId("main"),
    mediaKind: MediaKind.Video,
    assetSha256: assetSha256(VIDEO_HASH),
    startFlicks: nonNegativeFlicks(0),
    durationFlicks: durationFlicks(secondsToFlicks(10)),
    sourceInFlicks: nonNegativeFlicks(0),
    speedMultiplier: 1,
  };
  if (!withSecrets) return [base];
  return [{ ...base, cookie: SENTINEL_SECRET } as unknown as ClipSpec];
}

function makeAssets(): AssetSummary[] {
  return [
    {
      sha256: assetSha256(VIDEO_HASH),
      mediaKind: MediaKind.Video,
      durationFlicks: durationFlicks(secondsToFlicks(10)),
      masterWidthPx: 1920,
      masterHeightPx: 1080,
    },
    {
      sha256: assetSha256(AUDIO_HASH),
      mediaKind: MediaKind.Audio,
      durationFlicks: durationFlicks(secondsToFlicks(10)),
      masterWidthPx: 1,
      masterHeightPx: 1,
      sampleRateHz: 48_000,
    },
  ];
}

function makeWords(withSecrets: boolean): TranscriptWord[] {
  const words: TranscriptWord[] = [
    {
      wordId: "word-1",
      text: "hello",
      startFlicks: nonNegativeFlicks(0),
      endFlicks: nonNegativeFlicks(secondsToFlicks(0.5)),
      confidenceNorm: 0.92,
      speakerId: "speaker-1",
    },
    {
      wordId: "word-2",
      text: "world",
      startFlicks: nonNegativeFlicks(secondsToFlicks(0.5)),
      endFlicks: nonNegativeFlicks(secondsToFlicks(1)),
      confidenceNorm: 0.95,
    },
  ];
  if (!withSecrets) return words;
  return words.map((word) => ({ ...word, token: SENTINEL_SECRET }) as unknown as TranscriptWord);
}

function makeSilences(): SilenceSpan[] {
  return [
    {
      startFlicks: nonNegativeFlicks(secondsToFlicks(1)),
      endFlicks: nonNegativeFlicks(secondsToFlicks(2)),
      peakDb: -42,
    },
  ];
}

/** Deterministic host implementing `ICodeModeHost`, optionally carrying unknown secret fields. */
export function makeHostFixture(options: HostFixtureOptions = {}): ICodeModeHost {
  const mode = options.mode ?? "dry_run";
  const revision = options.revision ?? 3;
  const withSecrets = options.withSecrets ?? true;

  const timeline = {
    getSummary: () => makeSummary(revision, withSecrets),
    getSelection: () => makeSelection(),
    getPlayheadFrame: () => makePlayhead(),
    getTracks: () => makeTracks(),
    getClips: (trackIdFilter?: ReturnType<typeof trackId>) => {
      const clips = makeClips(withSecrets);
      if (trackIdFilter === undefined) return clips;
      return clips.filter((clip) => clip.trackId === trackIdFilter);
    },
    getAssets: () => makeAssets(),
  };
  const semantic = {
    getTranscriptWords: (assetFilter?: ReturnType<typeof assetSha256>) => {
      if (assetFilter !== undefined && assetFilter !== assetSha256(AUDIO_HASH)) return [];
      return makeWords(withSecrets);
    },
    getSilences: (assetFilter?: ReturnType<typeof assetSha256>) => {
      if (assetFilter !== undefined && assetFilter !== assetSha256(AUDIO_HASH)) return [];
      return makeSilences();
    },
  };
  return { timeline, semantic, mode } as ICodeModeHost;
}

/** Generates valid erasable-TypeScript code emitting a deterministic DeltaBundle. */
export function makeValidScript(
  options: {
    readonly label?: string;
    readonly mode?: ExecuteMode;
    readonly bundleId?: string;
    readonly txId?: string;
    readonly prompt?: string;
  } = {},
): string {
  const label = JSON.stringify(options.label ?? "sandbox-test");
  const modeValue = options.mode ?? "dry_run";
  const modeExpr = modeValue === "propose" ? "ExecuteMode.Propose" : "ExecuteMode.DryRun";
  const bundleId = JSON.stringify(options.bundleId ?? "bundle-fixture");
  const txId = JSON.stringify(options.txId ?? "tx-fixture");
  const prompt = JSON.stringify(options.prompt ?? "Create intro voiceover");
  return [
    "const summary = getSummary();",
    "const tx: TransactionBuilder = new TransactionBuilder({",
    `  txId: transactionId(${txId}),`,
    "  baseRev: revisionNumber(summary.revision),",
    `  provenance: { actor: TransactionActor.Agent, label: ${label} },`,
    "});",
    'tx.addTrack(trackId("overlay"), TrackKind.Overlay, "Overlay");',
    "const duration: DurationFlicks = durationFlicks(secondsToFlicks(2));",
    "const intentId: GenerateIntentId = tx.generate({",
    "  kind: GenerateIntentKind.VoiceoverTts,",
    '  targetTrackId: trackId("overlay"),',
    "  startFlicks: nonNegativeFlicks(0),",
    "  durationFlicks: duration,",
    `  prompt: ${prompt},`,
    "  estimatedCreditsMax: estimateDefaultIntentCredits(GenerateIntentKind.VoiceoverTts, duration),",
    "});",
    "const built: Transaction = tx.build();",
    "createDeltaBundle({",
    `  bundleId: transactionId(${bundleId}),`,
    "  baseRev: revisionNumber(summary.revision),",
    `  mode: ${modeExpr},`,
    "  transactions: [built],",
    "});",
  ].join("\n");
}

/** Host-side fixture bundle used by fake engines / worker protocol tests. */
export function makeValidBundle(
  baseRev = 3,
  mode: ExecuteMode = "dry_run",
  label = "worker-test",
): DeltaBundle {
  const tx = new TransactionBuilder({
    txId: transactionId("tx-worker"),
    baseRev: revisionNumber(baseRev),
    provenance: { actor: TransactionActor.Agent, label },
  });
  const duration = durationFlicks(secondsToFlicks(2));
  tx.addTrack(trackId("overlay"), TrackKind.Overlay, "Overlay");
  tx.generate({
    kind: GenerateIntentKind.VoiceoverTts,
    targetTrackId: trackId("overlay"),
    startFlicks: nonNegativeFlicks(0),
    durationFlicks: duration,
    prompt: "Create intro voiceover",
    estimatedCreditsMax: estimateDefaultIntentCredits(GenerateIntentKind.VoiceoverTts, duration),
  });
  return createDeltaBundle({
    bundleId: transactionId("bundle-worker"),
    baseRev: revisionNumber(baseRev),
    mode,
    transactions: [tx.build()],
  });
}
