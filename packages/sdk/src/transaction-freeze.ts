import type {
  ClipSpec,
  ContentAnchor,
  EditingRecipe,
  GenerateIntent,
  SpatialTransform,
} from "./timeline";
import type { TransactionProvenance } from "./transaction";

const MAX_DEEP_FREEZE_NODES = 1_024;

export function freezeTransform(transform: SpatialTransform): SpatialTransform {
  return Object.freeze({
    ...transform,
    positionNorm: Object.freeze({ ...transform.positionNorm }),
    anchorNorm: Object.freeze({ ...transform.anchorNorm }),
    scale: Object.freeze({ ...transform.scale }),
  });
}

export function freezeAnchor(anchor: ContentAnchor): ContentAnchor {
  return Object.freeze({ ...anchor });
}

export function freezeClipSpec(clip: ClipSpec): ClipSpec {
  const base: ClipSpec = { ...clip };
  if (clip.transform !== undefined) {
    (base as { transform: SpatialTransform }).transform = freezeTransform(clip.transform);
  }
  if (clip.anchor !== undefined) {
    (base as { anchor: ContentAnchor }).anchor = freezeAnchor(clip.anchor);
  }
  return Object.freeze(base);
}

export function freezeRecipe(recipe: EditingRecipe): EditingRecipe {
  return Object.freeze({
    ...recipe,
    captionStyle: Object.freeze({ ...recipe.captionStyle }),
    ducking: Object.freeze({ ...recipe.ducking }),
    silence: Object.freeze({ ...recipe.silence }),
  });
}

function cloneContainerShell(val: object): Record<string, unknown> | unknown[] {
  return Array.isArray(val) ? [] : {};
}

interface FreezeStackItem {
  readonly src: object;
  readonly dst: Record<string, unknown> | unknown[];
  readonly depth: number;
}

function copyContainerEntries(
  item: FreezeStackItem,
  seen: WeakMap<object, Record<string, unknown> | unknown[]>,
  created: Array<Record<string, unknown> | unknown[]>,
  stack: FreezeStackItem[],
): void {
  const srcRec = item.src as Record<string, unknown>;
  const dstRec = item.dst as Record<string, unknown>;
  for (const key of Object.keys(item.src)) {
    const val = srcRec[key];
    if (val === null || typeof val !== "object") {
      dstRec[key] = val;
      continue;
    }
    const existing = seen.get(val);
    if (existing !== undefined) {
      dstRec[key] = existing;
      continue;
    }
    const shell = cloneContainerShell(val);
    seen.set(val, shell);
    created.push(shell);
    dstRec[key] = shell;
    stack.push({ src: val, dst: shell, depth: item.depth + 1 });
  }
}

function deepCloneAndFreezeUnknown(root: Record<string, unknown>): Record<string, unknown> {
  const seen = new WeakMap<object, Record<string, unknown> | unknown[]>();
  const clonedRoot: Record<string, unknown> = {};
  seen.set(root, clonedRoot);
  const stack: FreezeStackItem[] = [{ src: root, dst: clonedRoot, depth: 0 }];
  const created: Array<Record<string, unknown> | unknown[]> = [clonedRoot];
  let visitedNodes = 0;

  while (stack.length > 0) {
    const item = stack.pop();
    if (!item) continue;
    visitedNodes += 1;
    if (visitedNodes > MAX_DEEP_FREEZE_NODES) {
      throw new RangeError("intent.metadata exceeded maximum allowed freeze nodes.");
    }
    if (item.depth <= 8) {
      copyContainerEntries(item, seen, created, stack);
    }
  }
  for (const obj of created) Object.freeze(obj);
  return clonedRoot;
}

export function freezeGenerateIntent(intent: GenerateIntent): GenerateIntent {
  const base: GenerateIntent = { ...intent };
  if (intent.anchor !== undefined) {
    (base as { anchor: ContentAnchor }).anchor = freezeAnchor(intent.anchor);
  }
  if (intent.metadata !== undefined) {
    (base as { metadata: Readonly<Record<string, unknown>> }).metadata = deepCloneAndFreezeUnknown(
      intent.metadata,
    );
  }
  return Object.freeze(base);
}

export function freezeProvenance(provenance: TransactionProvenance): TransactionProvenance {
  return Object.freeze({ ...provenance });
}
