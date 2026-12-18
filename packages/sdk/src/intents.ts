import { type Credits, credits, type DurationFlicks, FLICKS_PER_SECOND } from "./flicks";
import { type GenerateIntent, GenerateIntentKind } from "./timeline";

/** Maximum permitted character length for a `GenerateIntent` prompt. */
export const MAX_INTENT_PROMPT_CHARS = 2_000;

/** Maximum object nesting depth inspected by the iterative metadata scanner. */
export const MAX_METADATA_SCAN_DEPTH = 8;

/** Hard cap on visited metadata nodes to bound CPU time on adversarial inputs. */
const MAX_METADATA_SCAN_NODES = 10_000;

/** Maximum length for identifier fields on `GenerateIntent` payloads. */
const MAX_ID_LENGTH = 128;

/** Exact canonical unit credit rates aligned with `GTM_AND_ECONOMICS.md §4.2`. */
export const DEFAULT_CREDIT_RATES = {
  localAction: 0,
  aiEditPass: 2,
  ttsPerMinute: 10,
  genVideoPer5s: 40,
} as const;

const FLICKS_PER_MINUTE_BIGINT = BigInt(FLICKS_PER_SECOND) * 60n;
const FLICKS_PER_5S_BIGINT = BigInt(FLICKS_PER_SECOND) * 5n;

/** Case-insensitive metadata key fragments forbidden on declarative intents. */
const SECRET_KEY_SUBSTRINGS: readonly string[] = [
  "apikey",
  "api_key",
  "secret",
  "password",
  "token",
  "authorization",
  "cookie",
  "credential",
  "privatekey",
  "private_key",
  "accesskey",
  "access_key",
];

/** Boundary-aware credential prefix matcher (`sk-`, `ghp_`, `eyJ`, `AKIA`). */
const SECRET_PREFIX_REGEX = /(?:^|[^A-Za-z0-9])(?:sk-|ghp_|eyJ|AKIA)/;

/** Case-insensitive HTTP Bearer token matcher (`Bearer <token>`). */
const BEARER_TOKEN_REGEX = /\bbearer\s+[a-z0-9._-]{8,}/i;

const ALLOWED_INTENT_KINDS: ReadonlySet<string> = new Set<string>(
  Object.values(GenerateIntentKind),
);

/** Non-mutating validation outcome returned by SDK contract validators. */
export type ValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly errors: readonly string[] };

interface ScanFrame {
  readonly phase: "enter" | "exit";
  readonly value: unknown;
  readonly depth: number;
  readonly path: string;
}

function isValidIdString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    value.trim().length > 0
  );
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function containsSecretToken(text: string): boolean {
  return SECRET_PREFIX_REGEX.test(text) || BEARER_TOKEN_REGEX.test(text);
}

function isSecretKeyName(key: string): boolean {
  const lowered = key.toLowerCase();
  for (let i = 0; i < SECRET_KEY_SUBSTRINGS.length; i += 1) {
    const forbidden = SECRET_KEY_SUBSTRINGS[i];
    if (forbidden !== undefined && lowered.includes(forbidden)) {
      return true;
    }
  }
  return false;
}

function pushObjectChildren(
  value: object,
  depth: number,
  path: string,
  stack: ScanFrame[],
  errors: string[],
): void {
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i -= 1) {
      stack.push({ phase: "enter", value: value[i], depth: depth + 1, path: `${path}[${i}]` });
    }
    return;
  }
  const keys = Object.keys(value);
  const record = value as Record<string, unknown>;
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    const key = keys[i];
    if (key === undefined) {
      continue;
    }
    const childPath = `${path}.${key}`;
    if (isSecretKeyName(key)) {
      errors.push(`metadata contains forbidden secret key "${childPath}".`);
    }
    stack.push({ phase: "enter", value: record[key], depth: depth + 1, path: childPath });
  }
}

function scanObjectFrame(
  value: object,
  depth: number,
  path: string,
  ancestors: Set<object>,
  stack: ScanFrame[],
  errors: string[],
): void {
  if (ancestors.has(value)) {
    errors.push(`metadata contains circular reference at "${path}".`);
    return;
  }
  if (depth > MAX_METADATA_SCAN_DEPTH) {
    errors.push(`metadata exceeds maximum scan depth (${MAX_METADATA_SCAN_DEPTH}) at "${path}".`);
    return;
  }
  ancestors.add(value);
  stack.push({ phase: "exit", value, depth, path });
  pushObjectChildren(value, depth, path, stack, errors);
}

function processScanFrame(
  frame: ScanFrame,
  ancestors: Set<object>,
  stack: ScanFrame[],
  errors: string[],
): void {
  if (frame.phase === "exit") {
    if (typeof frame.value === "object" && frame.value !== null) {
      ancestors.delete(frame.value);
    }
    return;
  }
  if (typeof frame.value === "string") {
    if (containsSecretToken(frame.value)) {
      errors.push(`metadata value at "${frame.path}" appears to contain a secret token.`);
    }
    return;
  }
  if (typeof frame.value === "object" && frame.value !== null) {
    scanObjectFrame(frame.value, frame.depth, frame.path, ancestors, stack, errors);
  }
}

/**
 * Iteratively scans `metadata` without recursion, tracking active ancestors in a `Set`
 * to detect cycles while rejecting nesting deeper than `MAX_METADATA_SCAN_DEPTH`.
 */
function scanMetadataForSecrets(metadata: unknown, errors: string[]): void {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) {
    errors.push("metadata must be a non-null plain object.");
    return;
  }
  const ancestors = new Set<object>();
  const stack: ScanFrame[] = [{ phase: "enter", value: metadata, depth: 0, path: "metadata" }];
  let visited = 0;

  while (stack.length > 0 && visited < MAX_METADATA_SCAN_NODES) {
    const frame = stack.pop();
    if (frame === undefined) {
      break;
    }
    visited += 1;
    processScanFrame(frame, ancestors, stack, errors);
  }

  if (stack.length > 0) {
    errors.push(`metadata exceeds maximum scan node limit (${MAX_METADATA_SCAN_NODES}).`);
  }
}

function validateProviderHint(providerHint: unknown, errors: string[]): void {
  if (!isValidIdString(providerHint)) {
    errors.push("providerHint must be a non-empty string (<= 128 chars).");
    return;
  }
  if (containsSecretToken(providerHint)) {
    errors.push("providerHint appears to contain a secret token.");
  }
}

function validateAnchor(anchor: NonNullable<GenerateIntent["anchor"]>, errors: string[]): void {
  if (typeof anchor !== "object" || anchor === null) {
    errors.push("anchor must be an object.");
    return;
  }
  if (!isValidIdString(anchor.clipId)) {
    errors.push("anchor.clipId must be a non-empty string (<= 128 chars).");
  }
  if (!isNonNegativeSafeInt(anchor.sourcePtsFlicks)) {
    errors.push("anchor.sourcePtsFlicks must be a non-negative safe int53 integer.");
  }
}

function validateOptionalFields(intent: GenerateIntent, errors: string[]): void {
  if (intent.providerHint !== undefined) {
    validateProviderHint(intent.providerHint, errors);
  }
  if (intent.anchor !== undefined) {
    validateAnchor(intent.anchor, errors);
  }
  if (intent.metadata !== undefined) {
    scanMetadataForSecrets(intent.metadata, errors);
  }
}

function validatePrompt(prompt: unknown, errors: string[]): void {
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    errors.push("prompt must be a non-empty string.");
    return;
  }
  if (prompt.length > MAX_INTENT_PROMPT_CHARS) {
    errors.push(`prompt exceeds maximum length of ${MAX_INTENT_PROMPT_CHARS} chars.`);
  }
  if (containsSecretToken(prompt)) {
    errors.push("prompt appears to contain a secret credential or bearer token.");
  }
}

/** Validate a pure declarative `GenerateIntent` emitted by Code Mode (`REQ-AGT-03`). */
export function validateGenerateIntent(intent: GenerateIntent): ValidationResult {
  const errors: string[] = [];
  if (!isValidIdString(intent.intentId)) {
    errors.push("intentId must be a non-empty string (<= 128 chars).");
  }
  if (typeof intent.kind !== "string" || !ALLOWED_INTENT_KINDS.has(intent.kind)) {
    errors.push(`kind "${String(intent.kind)}" is not a supported GenerateIntentKind.`);
  }
  if (!isValidIdString(intent.targetTrackId)) {
    errors.push("targetTrackId must be a non-empty string (<= 128 chars).");
  }
  if (!isNonNegativeSafeInt(intent.startFlicks)) {
    errors.push("startFlicks must be a non-negative safe int53 integer.");
  }
  if (!isPositiveSafeInt(intent.durationFlicks)) {
    errors.push("durationFlicks must be a positive safe int53 integer (>= 1).");
  }
  validatePrompt(intent.prompt, errors);
  if (!isNonNegativeSafeInt(intent.estimatedCreditsMax)) {
    errors.push("estimatedCreditsMax must be a non-negative safe int53 integer.");
  }
  validateOptionalFields(intent, errors);
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Overflow-checked sum of `estimatedCreditsMax` across declarative intents. */
export function computeEstimatedCredits(
  intents: readonly Pick<GenerateIntent, "estimatedCreditsMax">[],
): Credits {
  let total = 0n;
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  for (let i = 0; i < intents.length; i += 1) {
    const entry = intents[i];
    if (entry === undefined) {
      continue;
    }
    if (!isNonNegativeSafeInt(entry.estimatedCreditsMax)) {
      throw new RangeError(
        `estimatedCreditsMax at index ${i} must be a non-negative safe int53 integer.`,
      );
    }
    total += BigInt(entry.estimatedCreditsMax);
    if (total > maxSafe) {
      throw new RangeError("computeEstimatedCredits overflowed JS int53 bounds.");
    }
  }
  return credits(Number(total));
}

function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

/** Estimate default credit cost for an intent kind and duration using `DEFAULT_CREDIT_RATES`. */
export function estimateDefaultIntentCredits(
  kind: GenerateIntentKind,
  durationFlicks: DurationFlicks,
): Credits {
  if (!isPositiveSafeInt(durationFlicks)) {
    throw new RangeError(
      `durationFlicks must be a positive safe int53 integer, got ${durationFlicks}.`,
    );
  }
  const durationBig = BigInt(durationFlicks);
  switch (kind) {
    case GenerateIntentKind.BrollVideo: {
      const blocks = ceilDivBigInt(durationBig, FLICKS_PER_5S_BIGINT);
      return credits(Number(blocks * BigInt(DEFAULT_CREDIT_RATES.genVideoPer5s)));
    }
    case GenerateIntentKind.VoiceoverTts: {
      const minutes = ceilDivBigInt(durationBig, FLICKS_PER_MINUTE_BIGINT);
      return credits(Number(minutes * BigInt(DEFAULT_CREDIT_RATES.ttsPerMinute)));
    }
    case GenerateIntentKind.CaptionTranslate:
    case GenerateIntentKind.ImageAsset:
    case GenerateIntentKind.MusicBed:
    case GenerateIntentKind.SfxClip:
      return credits(DEFAULT_CREDIT_RATES.aiEditPass);
  }
}
