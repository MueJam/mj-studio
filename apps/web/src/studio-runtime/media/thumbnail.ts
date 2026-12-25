export interface ImageDimensions {
  readonly widthPx: number;
  readonly heightPx: number;
}

// High-resolution, aspect-preserving posters keep stage fallback frames sharp (no 160x90 pixelation)
// when a video frame is still seeking or when a container falls back to its poster.
const THUMB_MAX_EDGE_PX = 1280;
const THUMB_TIMEOUT_MS = 4_000;

function thumbnailDimensions(
  sourceWidthPx: number,
  sourceHeightPx: number,
): { readonly widthPx: number; readonly heightPx: number } {
  const safestWidth = Math.max(1, sourceWidthPx);
  const safestHeight = Math.max(1, sourceHeightPx);
  const scale = Math.min(1, THUMB_MAX_EDGE_PX / Math.max(safestWidth, safestHeight));
  return {
    widthPx: Math.max(2, Math.round((safestWidth * scale) / 2) * 2),
    heightPx: Math.max(2, Math.round((safestHeight * scale) / 2) * 2),
  };
}

function drawThumbnailFrame(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  sourceWidthPx: number,
  sourceHeightPx: number,
): CanvasRenderingContext2D | null {
  const dims = thumbnailDimensions(sourceWidthPx, sourceHeightPx);
  canvas.width = dims.widthPx;
  canvas.height = dims.heightPx;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#111113";
  ctx.fillRect(0, 0, dims.widthPx, dims.heightPx);
  ctx.drawImage(source, 0, 0, dims.widthPx, dims.heightPx);
  return ctx;
}

function canvasToWebpBytes(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) {
          resolve(null);
          return;
        }
        void blob.arrayBuffer().then(
          (buffer) => resolve(new Uint8Array(buffer)),
          () => resolve(null),
        );
      },
      "image/webp",
      0.82,
    );
  });
}

export async function measureImageFile(file: File): Promise<ImageDimensions | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(file);
    const dims = { widthPx: bitmap.width, heightPx: bitmap.height };
    bitmap.close();
    return dims;
  } catch {
    return null;
  }
}

async function renderImageThumbnail(file: File): Promise<Uint8Array | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      if (drawThumbnailFrame(canvas, bitmap, bitmap.width, bitmap.height) === null) return null;
      return await canvasToWebpBytes(canvas);
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

function renderVideoThumbnail(file: File): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const cleanup = (): void => {
      window.clearTimeout(timer);
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("seeked", onReady);
      video.removeEventListener("error", onError);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
    const finish = (bytes: Uint8Array | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(bytes);
    };
    const capture = async (): Promise<void> => {
      try {
        if (video.videoWidth <= 0 || video.videoHeight <= 0) {
          finish(null);
          return;
        }
        const canvas = document.createElement("canvas");
        if (drawThumbnailFrame(canvas, video, video.videoWidth, video.videoHeight) === null) {
          finish(null);
          return;
        }
        finish(await canvasToWebpBytes(canvas));
      } catch {
        finish(null);
      }
    };
    const onReady = (): void => {
      if (video.readyState < 2) return;
      if (video.currentTime === 0 && video.duration > 0.15) {
        video.currentTime = Math.min(0.1, video.duration / 3);
        return;
      }
      void capture();
    };
    const onError = (): void => finish(null);
    const timer = window.setTimeout(() => finish(null), THUMB_TIMEOUT_MS);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.addEventListener("loadeddata", onReady);
    video.addEventListener("seeked", onReady);
    video.addEventListener("error", onError);
    video.src = url;
    video.load();
  });
}

export async function createMediaThumbnail(
  file: File,
  kind: "video" | "image" | "audio" | "caption",
): Promise<Uint8Array | null> {
  if (kind === "image") return renderImageThumbnail(file);
  if (kind === "video") return renderVideoThumbnail(file);
  return null;
}
