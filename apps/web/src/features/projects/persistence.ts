import {
  type MediaAssetStore,
  MemoryMediaAssetStore,
  OpfsMediaAssetStore,
} from "../media-bin/asset-store";
import { getBrowserOpfsRoot } from "./opfs-ports";
import {
  MemoryProjectRepository,
  OpfsProjectRepository,
  type ProjectRepository,
} from "./project-storage";

export interface BrowserPersistence {
  readonly repository: ProjectRepository;
  readonly assetStore: MediaAssetStore;
  readonly storageLabel: "opfs" | "memory";
}

export async function openBrowserPersistence(
  nowMs: () => number = Date.now,
): Promise<BrowserPersistence> {
  try {
    const root = await getBrowserOpfsRoot();
    const [repository, assetStore] = await Promise.all([
      OpfsProjectRepository.open(root, nowMs),
      OpfsMediaAssetStore.open(root),
    ]);
    return { repository, assetStore, storageLabel: "opfs" };
  } catch {
    return createMemoryPersistence(nowMs);
  }
}

export function createMemoryPersistence(nowMs: () => number = Date.now): BrowserPersistence {
  return {
    repository: new MemoryProjectRepository(nowMs),
    assetStore: new MemoryMediaAssetStore(),
    storageLabel: "memory",
  };
}
