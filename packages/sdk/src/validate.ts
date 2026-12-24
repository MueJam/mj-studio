import { canonicalizeJson } from "./canonical-json";
import { validateComponentLibrary } from "./components-validate";
import { computeEstimatedCredits, type ValidationResult, validateGenerateIntent } from "./intents";
import { validateEditingRecipe } from "./recipes";
import { type GenerateIntent, SCHEMA_VERSION } from "./timeline";
import type { DeltaBundle, Transaction } from "./transaction";

function collectErrors(label: string, result: ValidationResult, out: string[]): void {
  if (!result.ok) {
    for (const err of result.errors) {
      out.push(`${label}: ${err}`);
    }
  }
}

function validateIntentOp(
  label: string,
  intent: GenerateIntent,
  txIntentMap: Map<string, string>,
  errors: string[],
): void {
  if (txIntentMap.has(intent.intentId)) {
    errors.push(`${label}: duplicate intentId "${intent.intentId}".`);
  } else {
    try {
      txIntentMap.set(intent.intentId, canonicalizeJson(intent));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${label}.intent: failed canonical serialization (${msg}).`);
    }
  }
  collectErrors(`${label}.intent`, validateGenerateIntent(intent), errors);
}

function validateTransactionOps(
  tx: Transaction,
  txIntentMap: Map<string, string>,
  errors: string[],
): void {
  if (tx.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`tx[${tx.txId}].schemaVersion must be ${SCHEMA_VERSION}, got ${tx.schemaVersion}.`);
  }
  if (tx.ops.length === 0) {
    errors.push(`tx[${tx.txId}]: ops must not be empty.`);
  }
  for (let i = 0; i < tx.ops.length; i += 1) {
    const op = tx.ops[i];
    if (!op) continue;
    if (op.op === "add_generate_intent") {
      validateIntentOp(`tx[${tx.txId}].ops[${i}]`, op.intent, txIntentMap, errors);
    } else if (op.op === "apply_recipe") {
      collectErrors(`tx[${tx.txId}].ops[${i}].recipe`, validateEditingRecipe(op.recipe), errors);
    }
  }
}

function compareBundleIntent(
  label: string,
  intent: GenerateIntent,
  txIntentMap: Map<string, string>,
  seenBundleIds: Set<string>,
  errors: string[],
): void {
  collectErrors(label, validateGenerateIntent(intent), errors);
  if (seenBundleIds.has(intent.intentId)) {
    errors.push(`${label}: duplicate intentId "${intent.intentId}".`);
    return;
  }
  seenBundleIds.add(intent.intentId);
  const expectedCanonical = txIntentMap.get(intent.intentId);
  if (expectedCanonical === undefined) {
    errors.push(`${label}: intentId "${intent.intentId}" has no matching transaction op.`);
    return;
  }
  try {
    if (canonicalizeJson(intent) !== expectedCanonical) {
      errors.push(`${label}: intentId "${intent.intentId}" differs from transaction op.`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(`${label}: failed canonical serialization (${msg}).`);
  }
}

function validateBundleIntentParity(
  bundleIntents: readonly GenerateIntent[],
  txIntentMap: Map<string, string>,
  errors: string[],
): void {
  const seenBundleIds = new Set<string>();
  for (let i = 0; i < bundleIntents.length; i += 1) {
    const intent = bundleIntents[i];
    if (intent !== undefined) {
      compareBundleIntent(`generateIntents[${i}]`, intent, txIntentMap, seenBundleIds, errors);
    }
  }
  for (const intentId of txIntentMap.keys()) {
    if (!seenBundleIds.has(intentId)) {
      errors.push(`generateIntents: missing transaction op intentId "${intentId}".`);
    }
  }
}

/**
 * Full integration validator for an emitted `DeltaBundle` prior to commit or `T-022` approval.
 * Verifies transaction schema versions, runs `validateGenerateIntent()` + `validateEditingRecipe()`,
 * enforces exact 1:1 parity between transaction ops and `bundle.generateIntents`, and checks credit sum.
 */
export function validateDeltaBundle(bundle: DeltaBundle): ValidationResult {
  const errors: string[] = [];
  if (bundle.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${SCHEMA_VERSION}, got ${bundle.schemaVersion}.`);
  }

  const txIntentMap = new Map<string, string>();
  for (const tx of bundle.transactions) {
    validateTransactionOps(tx, txIntentMap, errors);
  }
  validateBundleIntentParity(bundle.generateIntents, txIntentMap, errors);
  if (bundle.components !== undefined) {
    collectErrors("components", validateComponentLibrary(bundle.components), errors);
  }

  try {
    const expectedTotal = computeEstimatedCredits(bundle.generateIntents);
    if (bundle.estimatedCreditsTotal !== expectedTotal) {
      errors.push(
        `estimatedCreditsTotal (${bundle.estimatedCreditsTotal}) does not match sum (${expectedTotal}).`,
      );
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
