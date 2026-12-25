import { type DeltaBundle, type GenerateIntent, GenerateIntentKind } from "@muejam/sdk";
import type { DiffPolicy, DiffPolicyViolation } from "./diff-types";

export const DEFAULT_DIFF_POLICY: DiffPolicy = Object.freeze({
  maxIntentsPerExecution: 64,
  maxEstimatedCredits: 1_000,
  allowedIntentKinds: Object.freeze([
    GenerateIntentKind.BrollVideo,
    GenerateIntentKind.VoiceoverTts,
    GenerateIntentKind.ImageAsset,
    GenerateIntentKind.MusicBed,
    GenerateIntentKind.SfxClip,
    GenerateIntentKind.CaptionTranslate,
  ]),
});

export const MAX_DIFF_BUNDLE_BYTES = 256 * 1024;

export interface SpendEvaluation {
  readonly intents: readonly GenerateIntent[];
  readonly estimatedCreditsTotal: number;
  readonly policyViolations: readonly DiffPolicyViolation[];
  readonly withinPolicy: boolean;
  readonly injectionFlagged: boolean;
}

/**
 * Recomputes total credits strictly from per-intent `estimatedCreditsMax`,
 * never trusting a precomputed/forged `bundle.estimatedCreditsTotal`.
 */
export function sumIntentCreditsSafe(
  intents: readonly Pick<GenerateIntent, "estimatedCreditsMax">[],
):
  | {
      readonly ok: true;
      readonly total: number;
    }
  | { readonly ok: false; readonly message: string } {
  let total = 0n;
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  for (let i = 0; i < intents.length; i += 1) {
    const entry = intents[i];
    if (entry === undefined) continue;
    const cost = entry.estimatedCreditsMax;
    if (typeof cost !== "number" || !Number.isSafeInteger(cost) || cost < 0) {
      return { ok: false, message: `Intent #${i + 1} has invalid estimatedCreditsMax.` };
    }
    total += BigInt(cost);
    if (total > maxSafe) {
      return { ok: false, message: "Estimated credits overflowed safe int53 bounds." };
    }
  }
  return { ok: true, total: Number(total) };
}

function checkIntentAllowlist(
  intents: readonly GenerateIntent[],
  policy: DiffPolicy,
  violations: DiffPolicyViolation[],
): void {
  const allowed = new Set<string>(policy.allowedIntentKinds);
  const flagged = new Set<string>();
  for (const intent of intents) {
    if (!allowed.has(intent.kind) && !flagged.has(intent.kind)) {
      flagged.add(intent.kind);
      violations.push({
        code: "intent_kind_not_allowed",
        message: `Intent kind "${intent.kind}" is disallowed by spend policy.`,
      });
    }
  }
}

export function evaluateBundleSpend(
  bundle: Pick<DeltaBundle, "generateIntents" | "estimatedCreditsTotal">,
  policy: DiffPolicy = DEFAULT_DIFF_POLICY,
): SpendEvaluation {
  const intents = bundle.generateIntents;
  const violations: DiffPolicyViolation[] = [];
  const sum = sumIntentCreditsSafe(intents);
  const total = sum.ok ? sum.total : Number.MAX_SAFE_INTEGER;
  if (!sum.ok) {
    violations.push({ code: "invalid_bundle", message: sum.message });
  }
  if (intents.length > policy.maxIntentsPerExecution) {
    violations.push({
      code: "intent_count_exceeded",
      message: `${intents.length} intents exceed policy cap of ${policy.maxIntentsPerExecution}.`,
    });
  }
  if (total > policy.maxEstimatedCredits) {
    violations.push({
      code: "credits_exceeded",
      message: `Estimated cost ${total} credits exceeds policy cap of ${policy.maxEstimatedCredits}.`,
    });
  }
  checkIntentAllowlist(intents, policy, violations);
  return {
    intents,
    estimatedCreditsTotal: total,
    policyViolations: violations,
    withinPolicy: violations.length === 0,
    injectionFlagged:
      intents.length > policy.maxIntentsPerExecution || total > policy.maxEstimatedCredits,
  };
}

export function formatCreditsLabel(credits: number): string {
  return credits === 1 ? "1 credit" : `${credits.toLocaleString("en-US")} credits`;
}
