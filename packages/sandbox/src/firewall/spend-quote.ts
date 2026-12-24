import {
  type Credits,
  type DeltaBundle,
  type DurationFlicks,
  type ExecuteMode,
  type GenerateIntent,
  type GenerateIntentId,
  GenerateIntentKind,
  type NonNegativeFlicks,
  type RevisionNumber,
  type TrackId,
  validateDeltaBundle,
} from "@muejam/sdk";
import { z } from "zod";
import { FirewallError } from "./errors";

const MAX_PLAIN_JSON_DEPTH = 32;
const MAX_PLAIN_JSON_NODES = 50_000;
const MAX_POLICY_INTENTS = 10_000;
const MAX_ID_CHARS = 128;

const VALID_INTENT_KINDS: readonly GenerateIntentKind[] = Object.freeze([
  GenerateIntentKind.BrollVideo,
  GenerateIntentKind.VoiceoverTts,
  GenerateIntentKind.ImageAsset,
  GenerateIntentKind.MusicBed,
  GenerateIntentKind.SfxClip,
  GenerateIntentKind.CaptionTranslate,
]);
const VALID_KIND_SET = new Set<string>(VALID_INTENT_KINDS);

export interface GenerateIntentFirewallPolicy {
  readonly maxIntentsPerExecution: number;
  readonly maxEstimatedCredits: number;
  readonly allowedIntentKinds: readonly GenerateIntentKind[];
}

export const DEFAULT_GENERATE_INTENT_POLICY: GenerateIntentFirewallPolicy = Object.freeze({
  maxIntentsPerExecution: 64,
  maxEstimatedCredits: 1_000,
  allowedIntentKinds: VALID_INTENT_KINDS,
});

const policySchema = z
  .object({
    maxIntentsPerExecution: z.number().int().min(1).max(MAX_POLICY_INTENTS),
    maxEstimatedCredits: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    allowedIntentKinds: z.array(z.string().min(1).max(64)).min(1).max(VALID_INTENT_KINDS.length),
  })
  .strict();

export function resolveGenerateIntentPolicy(
  overrides: Partial<GenerateIntentFirewallPolicy> = {},
): GenerateIntentFirewallPolicy {
  const candidate = { ...DEFAULT_GENERATE_INTENT_POLICY, ...overrides };
  const parsed = policySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new FirewallError("invalid_policy", "GenerateIntent firewall policy failed validation.");
  }
  const allowed: GenerateIntentKind[] = [];
  const seen = new Set<string>();
  for (const kind of parsed.data.allowedIntentKinds) {
    if (!VALID_KIND_SET.has(kind) || seen.has(kind)) {
      throw new FirewallError(
        "invalid_policy",
        "GenerateIntent firewall policy has invalid allowedIntentKinds.",
      );
    }
    seen.add(kind);
    allowed.push(kind as GenerateIntentKind);
  }
  return Object.freeze({
    maxIntentsPerExecution: parsed.data.maxIntentsPerExecution,
    maxEstimatedCredits: parsed.data.maxEstimatedCredits,
    allowedIntentKinds: Object.freeze(allowed),
  });
}

const envelopeSchema = z
  .object({
    schemaVersion: z.number().int(),
    sdkVersion: z.string(),
    bundleId: z.string().min(1).max(MAX_ID_CHARS),
    baseRev: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    mode: z.enum(["dry_run", "propose"]),
    transactions: z.array(z.unknown()).max(MAX_POLICY_INTENTS),
    generateIntents: z.array(z.unknown()).max(MAX_POLICY_INTENTS),
    estimatedCreditsTotal: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    components: z.array(z.unknown()).max(100).optional(),
  })
  .strict();

interface CloneBudget {
  nodes: number;
}

function invalidBundle(message: string, cause?: unknown): FirewallError {
  return new FirewallError("invalid_bundle", message, { cause });
}

function clonePrimitive(value: string | number | boolean | null): string | number | boolean | null {
  if (typeof value !== "number") {
    return value;
  }
  if (!Number.isFinite(value)) {
    throw invalidBundle("DeltaBundle contains a non-finite number.");
  }
  return Object.is(value, -0) ? 0 : value;
}

function clonePlainArray(value: readonly unknown[], depth: number, budget: CloneBudget): unknown[] {
  if (value.length > MAX_PLAIN_JSON_NODES) {
    throw invalidBundle("DeltaBundle contains an oversized array.");
  }
  const output = new Array<unknown>(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (descriptor === undefined || !("value" in descriptor) || descriptor.get !== undefined) {
      throw invalidBundle("DeltaBundle contains an invalid array entry.");
    }
    output[index] = clonePlainValue(descriptor.value, depth + 1, budget);
  }
  return output;
}

function clonePlainObject(
  value: Record<string, unknown>,
  depth: number,
  budget: CloneBudget,
): Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw invalidBundle("DeltaBundle contains a non-plain object.");
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw invalidBundle("DeltaBundle contains symbol properties.");
  }
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor) || descriptor.get !== undefined) {
      throw invalidBundle("DeltaBundle contains accessor properties.");
    }
    if (descriptor.set !== undefined) {
      throw invalidBundle("DeltaBundle contains accessor properties.");
    }
    Object.defineProperty(output, key, {
      value: clonePlainValue(descriptor.value, depth + 1, budget),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return output;
}

function clonePlainValue(value: unknown, depth: number, budget: CloneBudget): unknown {
  if (depth > MAX_PLAIN_JSON_DEPTH) {
    throw invalidBundle("DeltaBundle exceeds maximum nesting depth.");
  }
  budget.nodes += 1;
  if (budget.nodes > MAX_PLAIN_JSON_NODES) {
    throw invalidBundle("DeltaBundle exceeds maximum node count.");
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return clonePrimitive(value);
  }
  if (Array.isArray(value)) {
    return clonePlainArray(value, depth, budget);
  }
  if (typeof value === "object") {
    return clonePlainObject(value as Record<string, unknown>, depth, budget);
  }
  throw invalidBundle("DeltaBundle must be plain JSON.");
}

export function deepFreezeJson<T>(root: T): T {
  const stack: unknown[] = [root];
  const seen = new WeakSet<object>();
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === null || typeof current !== "object" || seen.has(current)) {
      continue;
    }
    seen.add(current);
    Object.freeze(current);
    for (const value of Object.values(current)) {
      stack.push(value);
    }
  }
  return root;
}

/** Clones, validates, and deeply freezes an untrusted/forged DeltaBundle. */
export function validateAndFreezeBundle(raw: unknown): DeltaBundle {
  let cloned: unknown;
  try {
    cloned = clonePlainValue(raw, 0, { nodes: 0 });
  } catch (error) {
    if (error instanceof FirewallError) {
      throw error;
    }
    throw invalidBundle("DeltaBundle must be plain JSON.", error);
  }
  const envelope = envelopeSchema.safeParse(cloned);
  if (!envelope.success) {
    throw invalidBundle("DeltaBundle envelope failed validation.");
  }
  const bundle = envelope.data as unknown as DeltaBundle;
  let validation: ReturnType<typeof validateDeltaBundle>;
  try {
    validation = validateDeltaBundle(bundle);
  } catch (error) {
    throw invalidBundle("DeltaBundle validation failed.", error);
  }
  if (!validation.ok) {
    const details = validation.errors.slice(0, 3).join("; ");
    throw invalidBundle(`DeltaBundle failed validation: ${details}`);
  }
  return deepFreezeJson(bundle);
}

export type GenerateIntentPolicyViolationCode =
  | "intent_count_exceeded"
  | "credits_exceeded"
  | "intent_kind_not_allowed";

export interface GenerateIntentPolicyViolation {
  readonly code: GenerateIntentPolicyViolationCode;
  readonly message: string;
  readonly kind?: GenerateIntentKind;
}

export interface GenerateIntentQuoteItem {
  readonly intentId: GenerateIntentId;
  readonly kind: GenerateIntentKind;
  readonly targetTrackId: TrackId;
  readonly startFlicks: NonNegativeFlicks;
  readonly durationFlicks: DurationFlicks;
  readonly promptChars: number;
  readonly estimatedCreditsMax: Credits;
}

export interface GenerateIntentSpendQuote {
  readonly bundleId: string;
  readonly baseRev: RevisionNumber;
  readonly mode: ExecuteMode;
  readonly intentCount: number;
  readonly intentCountsByKind: Readonly<Record<GenerateIntentKind, number>>;
  readonly estimatedCreditsTotal: Credits;
  readonly requiresApproval: boolean;
  readonly requiresReservation: boolean;
  readonly withinPolicy: boolean;
  readonly policyViolations: readonly GenerateIntentPolicyViolation[];
  readonly intents: readonly GenerateIntentQuoteItem[];
}

export interface PreparedGenerateIntentBundle {
  readonly bundle: DeltaBundle;
  readonly quote: GenerateIntentSpendQuote;
  readonly policy: GenerateIntentFirewallPolicy;
}

function emptyKindCounts(): Record<GenerateIntentKind, number> {
  return {
    [GenerateIntentKind.BrollVideo]: 0,
    [GenerateIntentKind.VoiceoverTts]: 0,
    [GenerateIntentKind.ImageAsset]: 0,
    [GenerateIntentKind.MusicBed]: 0,
    [GenerateIntentKind.SfxClip]: 0,
    [GenerateIntentKind.CaptionTranslate]: 0,
  };
}

function quoteItem(intent: GenerateIntent): GenerateIntentQuoteItem {
  return {
    intentId: intent.intentId,
    kind: intent.kind,
    targetTrackId: intent.targetTrackId,
    startFlicks: intent.startFlicks,
    durationFlicks: intent.durationFlicks,
    promptChars: intent.prompt.length,
    estimatedCreditsMax: intent.estimatedCreditsMax,
  };
}

function policyViolationsFor(
  intentCount: number,
  creditsTotal: Credits,
  countsByKind: Readonly<Record<GenerateIntentKind, number>>,
  policy: GenerateIntentFirewallPolicy,
): GenerateIntentPolicyViolation[] {
  const violations: GenerateIntentPolicyViolation[] = [];
  if (intentCount > policy.maxIntentsPerExecution) {
    violations.push({
      code: "intent_count_exceeded",
      message: `Intent count ${intentCount} exceeds policy limit ${policy.maxIntentsPerExecution}.`,
    });
  }
  if (creditsTotal > policy.maxEstimatedCredits) {
    violations.push({
      code: "credits_exceeded",
      message: `Estimated credits ${creditsTotal} exceed policy limit ${policy.maxEstimatedCredits}.`,
    });
  }
  const allowed = new Set<string>(policy.allowedIntentKinds);
  for (const kind of VALID_INTENT_KINDS) {
    if ((countsByKind[kind] ?? 0) > 0 && !allowed.has(kind)) {
      violations.push({
        code: "intent_kind_not_allowed",
        kind,
        message: `Intent kind "${kind}" is not allowed by policy.`,
      });
    }
  }
  return violations;
}

function buildQuoteForValidatedBundle(
  bundle: DeltaBundle,
  policy: GenerateIntentFirewallPolicy,
): GenerateIntentSpendQuote {
  const countsByKind = emptyKindCounts();
  const intents: GenerateIntentQuoteItem[] = [];
  for (const intent of bundle.generateIntents) {
    countsByKind[intent.kind] = (countsByKind[intent.kind] ?? 0) + 1;
    intents.push(quoteItem(intent));
  }
  const intentCount = intents.length;
  const creditsTotal = bundle.estimatedCreditsTotal;
  const policyViolations = policyViolationsFor(intentCount, creditsTotal, countsByKind, policy);
  const quote: GenerateIntentSpendQuote = {
    bundleId: bundle.bundleId,
    baseRev: bundle.baseRev,
    mode: bundle.mode,
    intentCount,
    intentCountsByKind: countsByKind,
    estimatedCreditsTotal: creditsTotal,
    requiresApproval: intentCount > 0,
    requiresReservation: creditsTotal > 0,
    withinPolicy: policyViolations.length === 0,
    policyViolations,
    intents,
  };
  return deepFreezeJson(quote);
}

/** Validates/clones/freezes a bundle and computes its pure spend quote under the resolved policy. */
export function prepareGenerateIntentBundle(
  rawBundle: unknown,
  policyOverrides: Partial<GenerateIntentFirewallPolicy> = {},
): PreparedGenerateIntentBundle {
  const policy = resolveGenerateIntentPolicy(policyOverrides);
  const bundle = validateAndFreezeBundle(rawBundle);
  const quote = buildQuoteForValidatedBundle(bundle, policy);
  return deepFreezeJson({ bundle, quote, policy });
}

/** Pure spend quote for a validated DeltaBundle. */
export function createGenerateIntentQuote(
  rawBundle: unknown,
  policyOverrides: Partial<GenerateIntentFirewallPolicy> = {},
): GenerateIntentSpendQuote {
  return prepareGenerateIntentBundle(rawBundle, policyOverrides).quote;
}
