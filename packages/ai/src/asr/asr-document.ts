import type { NonNegativeFlicks, TranscriptWord } from "@muejam/sdk";
import { ASR_SAMPLE_RATE_HZ, type AsrModelManifest, type AsrTranscriptDocument } from "./types";

/** Build the schema-valid transcript document emitted by Worker 7 after a job completes. */
export function buildTranscriptDocument(
  req: { readonly assetSha256: string },
  manifest: AsrModelManifest,
  durationFlicks: NonNegativeFlicks,
  words: readonly TranscriptWord[],
  silences: AsrTranscriptDocument["silences"],
): AsrTranscriptDocument {
  return {
    schemaVersion: 1,
    assetSha256: req.assetSha256,
    modelId: manifest.modelId,
    modelVersion: manifest.version,
    sampleRateHz: ASR_SAMPLE_RATE_HZ,
    durationFlicks,
    words,
    silences,
  };
}
