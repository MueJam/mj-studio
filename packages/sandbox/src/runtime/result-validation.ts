import { type DeltaBundle, type ExecuteMode, validateDeltaBundle } from "@muejam/sdk";
import { z } from "zod";
import { SandboxError } from "./errors";

const deltaBundleEnvelopeSchema = z
  .object({
    schemaVersion: z.number().int(),
    sdkVersion: z.string(),
    bundleId: z.string(),
    baseRev: z.number().int().nonnegative(),
    mode: z.enum(["dry_run", "propose"]),
    transactions: z.array(z.unknown()),
    generateIntents: z.array(z.unknown()),
    estimatedCreditsTotal: z.number().int().nonnegative(),
    components: z.array(z.unknown()).optional(),
  })
  .strict();

export interface ValidateBundleOptions {
  readonly mode?: ExecuteMode;
  readonly baseRev?: number;
}

function deepFreezeJson<T>(root: T): T {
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

/** Host-side trust boundary for serialized/incoming DeltaBundle results. */
export function validateSandboxBundle(
  raw: unknown,
  options: ValidateBundleOptions = {},
): DeltaBundle {
  const envelope = deltaBundleEnvelopeSchema.safeParse(raw);
  if (!envelope.success) {
    throw new SandboxError("invalid_result", "Sandbox result is not a DeltaBundle envelope.");
  }
  const bundle = envelope.data as unknown as DeltaBundle;
  let validation: ReturnType<typeof validateDeltaBundle>;
  try {
    validation = validateDeltaBundle(bundle);
  } catch (error) {
    throw new SandboxError("invalid_result", "Sandbox result failed DeltaBundle validation.", {
      cause: error,
    });
  }
  if (!validation.ok) {
    const details = validation.errors.slice(0, 3).join("; ");
    throw new SandboxError("invalid_result", `Sandbox result failed validation: ${details}`);
  }
  if (options.mode !== undefined && bundle.mode !== options.mode) {
    throw new SandboxError(
      "invalid_result",
      `DeltaBundle.mode "${bundle.mode}" does not match requested mode "${options.mode}".`,
    );
  }
  if (options.baseRev !== undefined && bundle.baseRev !== options.baseRev) {
    throw new SandboxError(
      "invalid_result",
      `DeltaBundle.baseRev ${bundle.baseRev} does not match sandbox kernel revision ${options.baseRev}.`,
    );
  }
  return deepFreezeJson(bundle);
}
