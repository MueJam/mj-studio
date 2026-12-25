import type {
  ExportContainerExt,
  ExportStreamChunk,
  IExportBlobStore,
  IExportFrameRenderer,
  IExportVideoFrame,
  IExportWriteStream,
} from "@muejam/media-engine";
import type { PreparedExportRuntime } from "./export-controller";
import type { ExportSettings } from "./export-presets";

export interface MemoryExportBlobStore extends IExportBlobStore {
  readExportBlob(exportId: string, ext: ExportContainerExt): Promise<Blob>;
  deleteExport(exportId: string, ext: ExportContainerExt): Promise<void>;
  hasExport(exportId: string, ext: ExportContainerExt): boolean;
  clear(): void;
}

interface RandomAccessBuffer {
  bytes: Uint8Array;
  length: number;
}

function makeBlobKey(exportId: string, ext: ExportContainerExt): string {
  return `${exportId}.${ext}`;
}

export function writeChunkAtPosition(target: RandomAccessBuffer, chunk: ExportStreamChunk): void {
  const endPos = chunk.position + chunk.data.byteLength;
  if (endPos > target.bytes.byteLength) {
    let nextCap = Math.max(target.bytes.byteLength * 2, 4_096);
    while (nextCap < endPos) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    if (target.length > 0) grown.set(target.bytes.subarray(0, target.length), 0);
    target.bytes = grown;
  }
  target.bytes.set(chunk.data, chunk.position);
  if (endPos > target.length) target.length = endPos;
}

function toArrayBufferCopy(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function createMemoryExportBlobStore(): MemoryExportBlobStore {
  const committed = new Map<string, Blob>();
  const active = new Map<string, RandomAccessBuffer>();

  return {
    async openExportStream(exportId: string, ext: ExportContainerExt): Promise<IExportWriteStream> {
      const key = makeBlobKey(exportId, ext);
      const buffer: RandomAccessBuffer = { bytes: new Uint8Array(4_096), length: 0 };
      active.set(key, buffer);
      let closed = false;

      const writable = new WritableStream<ExportStreamChunk>({
        write(chunk) {
          if (closed) throw new Error("Cannot write to closed export stream.");
          writeChunkAtPosition(buffer, chunk);
        },
      });

      return {
        writable,
        async commit() {
          if (closed) return;
          closed = true;
          active.delete(key);
          const mime = ext === "webm" ? "video/webm" : "video/mp4";
          const view = buffer.bytes.subarray(0, buffer.length);
          committed.set(key, new Blob([toArrayBufferCopy(view)], { type: mime }));
        },
        async abort() {
          if (closed) return;
          closed = true;
          active.delete(key);
          buffer.bytes = new Uint8Array(0);
          buffer.length = 0;
        },
      };
    },

    async readExportBlob(exportId: string, ext: ExportContainerExt): Promise<Blob> {
      const blob = committed.get(makeBlobKey(exportId, ext));
      if (blob === undefined) {
        throw new Error(`Export artifact not found: ${exportId}.${ext}`);
      }
      return blob;
    },

    async deleteExport(exportId: string, ext: ExportContainerExt): Promise<void> {
      const key = makeBlobKey(exportId, ext);
      active.delete(key);
      committed.delete(key);
    },

    hasExport(exportId: string, ext: ExportContainerExt): boolean {
      return committed.has(makeBlobKey(exportId, ext));
    },

    clear(): void {
      active.clear();
      committed.clear();
    },
  };
}

function createCanvasFrameRenderer(
  widthPx: number,
  heightPx: number,
): {
  readonly renderer: IExportFrameRenderer;
  readonly dispose: () => void;
} {
  let canvas: OffscreenCanvas | null = null;
  let ctx: OffscreenCanvasRenderingContext2D | null = null;

  const ensureContext = (): OffscreenCanvasRenderingContext2D => {
    if (typeof OffscreenCanvas === "undefined" || typeof VideoFrame === "undefined") {
      throw new Error("Local hardware export requires OffscreenCanvas and WebCodecs VideoFrame.");
    }
    if (canvas === null) {
      canvas = new OffscreenCanvas(widthPx, heightPx);
      ctx = canvas.getContext("2d");
    }
    if (ctx === null) {
      throw new Error("Failed to acquire 2D context for export frame rendering.");
    }
    return ctx;
  };

  const renderer: IExportFrameRenderer = {
    async renderFrameAtIndex(frameIdx, timestampUs, durationUs): Promise<IExportVideoFrame> {
      const context = ensureContext();
      context.fillStyle = "#0e1013";
      context.fillRect(0, 0, widthPx, heightPx);
      context.fillStyle = "#4300db";
      const bandX = (frameIdx * 16) % Math.max(1, widthPx);
      context.fillRect(bandX, 0, Math.max(16, Math.round(widthPx * 0.12)), heightPx);
      return new VideoFrame(canvas as OffscreenCanvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });
    },
  };

  return {
    renderer,
    dispose: () => {
      ctx = null;
      canvas = null;
    },
  };
}

export interface BrowserExportRuntimeDeps {
  readonly loadMediaEngine?: () => Promise<
    Pick<
      typeof import("@muejam/media-engine"),
      "createMediabunnyExportBackend" | "createMediabunnyPostMuxValidator"
    >
  >;
  readonly blobStore?: MemoryExportBlobStore;
  readonly frameRenderer?: IExportFrameRenderer;
}

export async function createBrowserExportRuntime(
  ctx: {
    readonly exportId: string;
    readonly settings: ExportSettings;
    readonly startFlicks: number;
    readonly endFlicks: number;
    readonly durationSec: number;
    readonly signal: AbortSignal;
  },
  deps?: BrowserExportRuntimeDeps,
): Promise<PreparedExportRuntime> {
  const loadEngine = deps?.loadMediaEngine ?? (() => import("@muejam/media-engine"));
  const mediaEngine = await loadEngine();
  const ext: ExportContainerExt = ctx.settings.container === "webm" ? "webm" : "mp4";
  const blobStore = deps?.blobStore ?? createMemoryExportBlobStore();
  const ownedCanvas =
    deps?.frameRenderer === undefined
      ? createCanvasFrameRenderer(ctx.settings.widthPx, ctx.settings.heightPx)
      : null;
  const frameRenderer =
    deps?.frameRenderer ?? (ownedCanvas as NonNullable<typeof ownedCanvas>).renderer;

  return {
    params: {
      blobStore,
      frameRenderer,
      backend: mediaEngine.createMediabunnyExportBackend(),
      postMuxValidator: mediaEngine.createMediabunnyPostMuxValidator(),
      readExportBlob: (id, containerExt) => blobStore.readExportBlob(id, containerExt),
      deleteExport: (id, containerExt) => blobStore.deleteExport(id, containerExt),
    },
    getDownloadBlob: async () =>
      blobStore.hasExport(ctx.exportId, ext) ? blobStore.readExportBlob(ctx.exportId, ext) : null,
    cleanup: () => {
      ownedCanvas?.dispose();
    },
  };
}
