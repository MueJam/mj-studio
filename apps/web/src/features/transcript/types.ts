import type { SilenceSpan, TranscriptWord } from "@muejam/sdk";

/** Minimal source-anchored transcript payload (compatible with `@muejam/ai/asr` `AsrTranscriptDocument`). */
export interface TranscriptDocumentData {
  readonly assetSha256: string;
  readonly language: string;
  readonly words: readonly TranscriptWord[];
  readonly silences: readonly SilenceSpan[];
}

export interface ProjectedTranscriptWord {
  readonly word: TranscriptWord;
  readonly clipId: string;
  readonly trackId: string;
  readonly timelineStartFlicks: number;
  readonly timelineEndFlicks: number;
}

export interface SilenceExcisionParams {
  readonly paddingMs: number;
  readonly minSilenceDurationMs: number;
}

export interface ITranscriptSourcePort {
  transcribeAsset?(assetSha256: string, signal?: AbortSignal): Promise<TranscriptDocumentData>;
}
