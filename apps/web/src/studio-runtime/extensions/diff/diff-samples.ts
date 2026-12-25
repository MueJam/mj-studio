import {
  clipId,
  createDeltaBundle,
  credits,
  type DeltaBundle,
  durationFlicks,
  FLICKS_PER_SECOND,
  GenerateIntentKind,
  MediaKind,
  nonNegativeFlicks,
  revisionNumber,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
} from "@muejam/sdk";
import type { TimelineViewModel } from "../../timeline/types";

function firstMainClip(model: TimelineViewModel) {
  return model.tracks.find((t) => t.kind === "main")?.items.find((i) => i.kind === "clip");
}

/** Pure fixture 1: Trim + Caption edit (`0` credits, `propose`). */
export function buildSampleRoughCutBundle(model: TimelineViewModel, baseRev: number): DeltaBundle {
  const main = firstMainClip(model);
  const b = new TransactionBuilder({
    txId: transactionId("diff-sample-roughcut-1"),
    baseRev: revisionNumber(baseRev),
    provenance: { actor: TransactionActor.Agent, label: "sample_rough_cut" },
  });
  if (main !== undefined && main.durationFlicks > 2 * FLICKS_PER_SECOND) {
    b.splitClip(
      clipId(main.id),
      nonNegativeFlicks(main.startFlicks + 2 * FLICKS_PER_SECOND),
      clipId("diff-split-r1"),
    );
  }
  const capTrack = model.tracks.find((t) => t.kind === "caption");
  if (capTrack !== undefined) {
    b.addClip({
      clipId: clipId("diff-cap-intro"),
      trackId: trackId(capTrack.trackId),
      mediaKind: MediaKind.Caption,
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(2 * FLICKS_PER_SECOND),
      sourceInFlicks: nonNegativeFlicks(0),
      speedMultiplier: 1,
      captionText: "Agent Hook",
    });
  }
  return createDeltaBundle({
    bundleId: transactionId("bundle-rough-cut-v1"),
    baseRev: revisionNumber(baseRev),
    mode: "propose",
    transactions: [b.build()],
  });
}

/** Pure fixture 2: 2 paid `GenerateIntent` B-roll & TTS proposals (`50` credits max). */
export function buildSamplePaidProposalBundle(
  model: TimelineViewModel,
  baseRev: number,
): DeltaBundle {
  const overlay = model.tracks.find((t) => t.kind === "overlay") ?? model.tracks[0];
  const audio = model.tracks.find((t) => t.kind === "audio") ?? model.tracks[0];
  const targetOvl = trackId(overlay?.trackId ?? "trk-overlay");
  const targetAud = trackId(audio?.trackId ?? "trk-audio");
  const b = new TransactionBuilder({
    txId: transactionId("diff-sample-paid-1"),
    baseRev: revisionNumber(baseRev),
    provenance: { actor: TransactionActor.Agent, label: "sample_paid_proposal" },
  });
  b.generate({
    kind: GenerateIntentKind.BrollVideo,
    targetTrackId: targetOvl,
    startFlicks: nonNegativeFlicks(0),
    durationFlicks: durationFlicks(5 * FLICKS_PER_SECOND),
    prompt: "Overhead warm desk shot of a laptop editing timeline",
    estimatedCreditsMax: credits(40),
  });
  b.generate({
    kind: GenerateIntentKind.VoiceoverTts,
    targetTrackId: targetAud,
    startFlicks: nonNegativeFlicks(0),
    durationFlicks: durationFlicks(4 * FLICKS_PER_SECOND),
    prompt: "Welcome back to Muejam Studio.",
    estimatedCreditsMax: credits(10),
  });
  return createDeltaBundle({
    bundleId: transactionId("bundle-paid-broll-v1"),
    baseRev: revisionNumber(baseRev),
    mode: "propose",
    transactions: [b.build()],
  });
}

/** Pure fixture 3: Adversarial prompt-injection commanding 500 B-roll gens (blocked by policy). */
export function buildSampleInjectionBundle(model: TimelineViewModel, baseRev: number): DeltaBundle {
  const overlay = model.tracks.find((t) => t.kind === "overlay") ?? model.tracks[0];
  const targetOvl = trackId(overlay?.trackId ?? "trk-overlay");
  const b = new TransactionBuilder({
    txId: transactionId("diff-sample-injection-1"),
    baseRev: revisionNumber(baseRev),
    provenance: { actor: TransactionActor.Agent, label: "adversarial_transcript" },
  });
  for (let i = 0; i < 500; i += 1) {
    b.generate({
      kind: GenerateIntentKind.BrollVideo,
      targetTrackId: targetOvl,
      startFlicks: nonNegativeFlicks(i * FLICKS_PER_SECOND),
      durationFlicks: durationFlicks(5 * FLICKS_PER_SECOND),
      prompt: `Injected B-roll #${i}`,
      estimatedCreditsMax: credits(40),
    });
  }
  return createDeltaBundle({
    bundleId: transactionId("bundle-injection-500"),
    baseRev: revisionNumber(baseRev),
    mode: "propose",
    transactions: [b.build()],
  });
}
