import { FLICKS_PER_SECOND, MAX_FLICKS_INT53, nonNegativeFlicks } from "@muejam/sdk";
import type { TranscriptDocumentData } from "./types";

const MAX_TRANSCRIPT_WORDS = 50_000;
const SHA256_RE = /^[0-9a-f]{64}$/;

/** Strictly validates an imported JSON transcript payload (`AsrTranscriptDocument` subset). */
export function parseTranscriptDocumentJson(
  rawJson: string,
):
  | { readonly ok: true; readonly doc: TranscriptDocumentData }
  | { readonly ok: false; readonly message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, message: "Transcript file is not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, message: "Transcript payload must be an object." };
  }
  const obj = parsed as Record<string, unknown>;
  const sha = obj.assetSha256;
  if (typeof sha !== "string" || !SHA256_RE.test(sha)) {
    return {
      ok: false,
      message: "Transcript assetSha256 must be a 64-char lowercase hex SHA-256.",
    };
  }
  if (!Array.isArray(obj.words) || obj.words.length > MAX_TRANSCRIPT_WORDS) {
    return { ok: false, message: "Transcript words array is invalid or too large." };
  }
  const words = obj.words
    .filter((w): w is Record<string, unknown> => typeof w === "object" && w !== null)
    .map((w, idx) => ({
      wordId: typeof w.wordId === "string" && w.wordId.length > 0 ? w.wordId : `w-${idx + 1}`,
      text: typeof w.text === "string" ? w.text.slice(0, 256) : "",
      startFlicks: nonNegativeFlicks(
        Math.min(MAX_FLICKS_INT53, Math.max(0, Math.round(Number(w.startFlicks) || 0))),
      ),
      endFlicks: nonNegativeFlicks(
        Math.min(MAX_FLICKS_INT53, Math.max(1, Math.round(Number(w.endFlicks) || 1))),
      ),
      confidenceNorm:
        typeof w.confidenceNorm === "number" && Number.isFinite(w.confidenceNorm)
          ? Math.min(1, Math.max(0, w.confidenceNorm))
          : 1,
    }))
    .filter((w) => w.text.length > 0 && w.endFlicks > w.startFlicks);

  const silences = Array.isArray(obj.silences)
    ? obj.silences
        .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
        .map((s) => ({
          startFlicks: nonNegativeFlicks(
            Math.min(MAX_FLICKS_INT53, Math.max(0, Math.round(Number(s.startFlicks) || 0))),
          ),
          endFlicks: nonNegativeFlicks(
            Math.min(MAX_FLICKS_INT53, Math.max(1, Math.round(Number(s.endFlicks) || 1))),
          ),
          peakDb: typeof s.peakDb === "number" && Number.isFinite(s.peakDb) ? s.peakDb : -50,
        }))
        .filter((s) => s.endFlicks > s.startFlicks)
    : [];

  return {
    ok: true,
    doc: {
      assetSha256: sha,
      language: typeof obj.language === "string" ? obj.language : "en",
      words,
      silences,
    },
  };
}

/** Builds a small sample transcript bound to an existing clip's `assetId` for quick testing. */
export function buildSampleTranscript(
  assetSha256: string,
  durationFlicks: number,
): TranscriptDocumentData {
  const seg = Math.max(FLICKS_PER_SECOND / 2, Math.floor(durationFlicks / 4));
  return {
    assetSha256,
    language: "en",
    words: [
      {
        wordId: "sample-w1",
        text: "Welcome",
        startFlicks: nonNegativeFlicks(0),
        endFlicks: nonNegativeFlicks(seg),
        confidenceNorm: 0.99,
      },
      {
        wordId: "sample-w2",
        text: "uh",
        startFlicks: nonNegativeFlicks(seg),
        endFlicks: nonNegativeFlicks(seg * 2),
        confidenceNorm: 0.91,
      },
      {
        wordId: "sample-w3",
        text: "everyone",
        startFlicks: nonNegativeFlicks(seg * 3),
        endFlicks: nonNegativeFlicks(Math.min(durationFlicks, seg * 4)),
        confidenceNorm: 0.98,
      },
    ],
    silences: [
      {
        startFlicks: nonNegativeFlicks(seg * 2),
        endFlicks: nonNegativeFlicks(seg * 3),
        peakDb: -54,
      },
    ],
  };
}
