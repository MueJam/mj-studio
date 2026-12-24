import {
  assetSha256,
  type ClipSpec,
  clipId,
  durationFlicks,
  nonNegativeFlicks,
  revisionNumber,
  type Transaction,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
} from "@muejam/sdk";

export interface CompileContext {
  readonly baseRev: number;
  readonly seq: number;
  readonly label: string;
}

export function compileTransaction(
  context: CompileContext,
  configure: (builder: TransactionBuilder) => void,
): Transaction {
  const builder = new TransactionBuilder({
    txId: transactionId(`studio-tx-${context.seq}`),
    baseRev: revisionNumber(Math.max(0, Math.round(context.baseRev))),
    provenance: {
      actor: TransactionActor.Human,
      label: context.label,
    },
  });
  configure(builder);
  return builder.build();
}

export interface ClipSpecInput {
  readonly clipId: string;
  readonly trackId: string;
  readonly mediaKind: ClipSpec["mediaKind"];
  readonly assetId: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly speedMultiplier: number;
  readonly gainLinear: number;
  readonly transform?: ClipSpec["transform"];
  readonly captionText?: string;
  readonly anchor?: { readonly clipId: string; readonly sourcePtsFlicks: number };
}

export function buildClipSpec(input: ClipSpecInput): ClipSpec {
  const digest = /^[0-9a-f]{64}$/.test(input.assetId) ? input.assetId : "0".repeat(64);
  const base: ClipSpec = {
    clipId: clipId(input.clipId),
    trackId: trackId(input.trackId),
    mediaKind: input.mediaKind,
    assetSha256: assetSha256(digest),
    startFlicks: nonNegativeFlicks(Math.max(0, Math.round(input.startFlicks))),
    durationFlicks: durationFlicks(Math.max(1, Math.round(input.durationFlicks))),
    sourceInFlicks: nonNegativeFlicks(Math.max(0, Math.round(input.sourceInFlicks))),
    speedMultiplier: Math.max(0.0625, input.speedMultiplier),
    gainLinear: Math.max(0, input.gainLinear),
  };
  return {
    ...base,
    ...(input.transform !== undefined ? { transform: input.transform } : {}),
    ...(input.captionText !== undefined ? { captionText: input.captionText } : {}),
    ...(input.anchor !== undefined
      ? {
          anchor: {
            clipId: clipId(input.anchor.clipId),
            sourcePtsFlicks: nonNegativeFlicks(input.anchor.sourcePtsFlicks),
          },
        }
      : {}),
  };
}
