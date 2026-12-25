import { isNotFoundError, type OpfsDirectoryHandleLike } from "../projects/opfs-ports";

export type MediaAssetKind = "orig" | "proxy" | "peaks" | "thumb";

const ROOT_DIR = "muejam-studio";
const MEDIA_DIR = "media";
const SAFE_PROJECT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;
const ASSET_ID_RE = /^[0-9a-f]{64}$/;

function assertProjectId(projectId: string): void {
  if (!SAFE_PROJECT_ID_RE.test(projectId)) throw new Error("Invalid project id for media storage.");
}

function assertAssetId(assetId: string): void {
  if (!ASSET_ID_RE.test(assetId)) throw new Error("Invalid media asset digest.");
}

export interface MediaAssetStore {
  writeOriginal(projectId: string, assetId: string, bytes: Uint8Array): Promise<void>;
  readOriginal(projectId: string, assetId: string): Promise<Uint8Array | null>;
  writeAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
    bytes: Uint8Array,
  ): Promise<void>;
  readAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
  ): Promise<Uint8Array | null>;
  deleteAsset(projectId: string, assetId: string): Promise<void>;
  clearProject(projectId: string): Promise<void>;
}

async function writeBytesFile(
  dir: OpfsDirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(bytes);
    await writable.close();
  } catch (error) {
    await writable.abort?.();
    throw error;
  }
}

export class OpfsMediaAssetStore implements MediaAssetStore {
  private readonly mediaDir: OpfsDirectoryHandleLike;
  private readonly projectDirs = new Map<string, Promise<OpfsDirectoryHandleLike>>();

  private constructor(mediaDir: OpfsDirectoryHandleLike) {
    this.mediaDir = mediaDir;
  }

  static async open(root: OpfsDirectoryHandleLike): Promise<OpfsMediaAssetStore> {
    const appDir = await root.getDirectoryHandle(ROOT_DIR, { create: true });
    const mediaDir = await appDir.getDirectoryHandle(MEDIA_DIR, { create: true });
    return new OpfsMediaAssetStore(mediaDir);
  }

  private projectDir(projectId: string): Promise<OpfsDirectoryHandleLike> {
    assertProjectId(projectId);
    const cached = this.projectDirs.get(projectId);
    if (cached !== undefined) return cached;
    const pending = this.mediaDir.getDirectoryHandle(projectId, { create: true });
    this.projectDirs.set(projectId, pending);
    return pending;
  }

  async writeOriginal(projectId: string, assetId: string, bytes: Uint8Array): Promise<void> {
    assertAssetId(assetId);
    const dir = await this.projectDir(projectId);
    await writeBytesFile(dir, `${assetId}.orig`, bytes);
  }

  async readOriginal(projectId: string, assetId: string): Promise<Uint8Array | null> {
    assertAssetId(assetId);
    return this.readFile(projectId, `${assetId}.orig`);
  }

  async writeAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
    bytes: Uint8Array,
  ): Promise<void> {
    assertAssetId(assetId);
    const dir = await this.projectDir(projectId);
    await writeBytesFile(dir, `${assetId}.${kind}`, bytes);
  }

  async readAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
  ): Promise<Uint8Array | null> {
    assertAssetId(assetId);
    return this.readFile(projectId, `${assetId}.${kind}`);
  }

  private async readFile(projectId: string, name: string): Promise<Uint8Array | null> {
    const dir = await this.projectDir(projectId);
    try {
      const handle = await dir.getFileHandle(name, { create: false });
      const file = await handle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (isNotFoundError(error)) return null;
      return null;
    }
  }

  async deleteAsset(projectId: string, assetId: string): Promise<void> {
    assertAssetId(assetId);
    const dir = await this.projectDir(projectId);
    for (const kind of ["orig", "proxy", "peaks", "thumb"] as const) {
      try {
        await dir.removeEntry(`${assetId}.${kind}`);
      } catch {
        // Missing files are expected when media was never proxied or had no audio.
      }
    }
  }

  async clearProject(projectId: string): Promise<void> {
    assertProjectId(projectId);
    this.projectDirs.delete(projectId);
    try {
      await this.mediaDir.removeEntry(projectId, { recursive: true });
    } catch {
      // A project with no imported media has no directory to remove.
    }
  }
}

export class MemoryMediaAssetStore implements MediaAssetStore {
  private readonly files = new Map<string, Uint8Array>();

  private key(projectId: string, assetId: string, suffix: string): string {
    assertProjectId(projectId);
    assertAssetId(assetId);
    return `${projectId}/${assetId}.${suffix}`;
  }

  async writeOriginal(projectId: string, assetId: string, bytes: Uint8Array): Promise<void> {
    this.files.set(this.key(projectId, assetId, "orig"), bytes.slice());
  }

  async readOriginal(projectId: string, assetId: string): Promise<Uint8Array | null> {
    return this.files.get(this.key(projectId, assetId, "orig")) ?? null;
  }

  async writeAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
    bytes: Uint8Array,
  ): Promise<void> {
    this.files.set(this.key(projectId, assetId, kind), bytes.slice());
  }

  async readAssetFile(
    projectId: string,
    assetId: string,
    kind: Exclude<MediaAssetKind, "orig">,
  ): Promise<Uint8Array | null> {
    return this.files.get(this.key(projectId, assetId, kind)) ?? null;
  }

  async deleteAsset(projectId: string, assetId: string): Promise<void> {
    for (const kind of ["orig", "proxy", "peaks", "thumb"] as const) {
      this.files.delete(this.key(projectId, assetId, kind));
    }
  }

  async clearProject(projectId: string): Promise<void> {
    assertProjectId(projectId);
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${projectId}/`)) this.files.delete(key);
    }
  }
}
