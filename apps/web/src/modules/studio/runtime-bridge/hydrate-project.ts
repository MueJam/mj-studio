import { getBrowserOpfsRoot } from "../../../studio-runtime/projects/opfs-ports";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { createSeedProject } from "../../../studio-runtime/projects/project-model";
import { OpfsProjectRepository } from "../../../studio-runtime/projects/project-storage";
import { fetchCloudProject } from "./cloud-project-adapter";
import type { ClipMediaRef } from "./legacy-blocks-types";
import { classifyProjectId } from "./project-id";

export type HydrationResult =
  | {
      readonly kind: "ready";
      readonly source: "seed" | "opfs" | "cloud";
      readonly doc: StudioProjectDocument;
      readonly cloudRevision?: number;
      readonly rawBlocksJson?: Readonly<Record<string, unknown>>;
      readonly clipMediaRefs?: Readonly<Record<string, ClipMediaRef>>;
    }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_found"; readonly scope: "local" | "cloud" }
  | { readonly kind: "corrupt"; readonly message: string }
  | { readonly kind: "offline"; readonly message: string };

export interface HydrateProjectOptions {
  readonly loadFromOpfs?: (id: string) => Promise<StudioProjectDocument | null>;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly nowMs?: number;
}

async function defaultLoadFromOpfs(id: string): Promise<StudioProjectDocument | null> {
  if (typeof navigator === "undefined" || typeof navigator.storage?.getDirectory !== "function") {
    return null;
  }
  try {
    const root = await getBrowserOpfsRoot();
    const repo = await OpfsProjectRepository.open(root);
    return await repo.load(id);
  } catch {
    return null;
  }
}

/**
 * Deterministic deep-link hydration:
 * 1. `null` -> seed project for `/[locale]/studio`.
 * 2. `local-*` / `local_*` -> OPFS ONLY (never calls `/api/projects/*`).
 * 3. UUID -> OPFS offline-first cache, then owned cloud project via `/api/projects/:id`.
 */
export async function hydrateStudioProject(
  projectId: string | null,
  options: HydrateProjectOptions = {},
): Promise<HydrationResult> {
  const nowMs = options.nowMs ?? Date.now();
  if (projectId === null) {
    return { kind: "ready", source: "seed", doc: createSeedProject(nowMs) };
  }
  const idKind = classifyProjectId(projectId);
  if (idKind === "invalid") {
    return { kind: "not_found", scope: "cloud" };
  }
  const loadOpfs = options.loadFromOpfs ?? defaultLoadFromOpfs;
  const localDoc = await loadOpfs(projectId);
  if (localDoc !== null) {
    return { kind: "ready", source: "opfs", doc: localDoc };
  }
  if (idKind === "local") {
    return { kind: "not_found", scope: "local" };
  }
  const cloud = await fetchCloudProject(projectId, {
    ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
    nowMs,
  });
  if (cloud.kind === "ok") {
    return {
      kind: "ready",
      source: "cloud",
      doc: cloud.doc,
      cloudRevision: cloud.revision,
      rawBlocksJson: cloud.rawBlocksJson,
      clipMediaRefs: cloud.clipMediaRefs,
    };
  }
  if (cloud.kind === "not_found") {
    return { kind: "not_found", scope: "cloud" };
  }
  return cloud;
}
