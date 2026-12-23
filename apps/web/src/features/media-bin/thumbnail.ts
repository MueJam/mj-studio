export interface ImageDimensions {
  readonly widthPx: number;
  readonly heightPx: number;
}

const THUMB_WIDTH_PX = 160;
const THUMB_HEIGHT_PX = 90;
const THUMB_TIMEOUT_MS = 4_000;

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidthPx: number,
  sourceHeightPx: number,
): void {
  const scale = Math.max(THUMB_WIDTH_PX / sourceWidthPx, THUMB_HEIGHT_PX / sourceHeightPx);
  const drawWidthPx = sourceWidthPx * scale;
  const drawHeightPx = sourceHeightPx * scale;
  const dx = (THUMB_WIDTH_PX - drawWidthPx) / 2;
  const dy = (THUMB_HEIGHT_PX - drawHeightPx) / 2;
  ctx.fillStyle = "#111113";
  ctx.fillRect(0, 0, THUMB_WIDTH_PX, THUMB_HEIGHT_PX);
  ctx.drawImage(source, dx, dy, drawWidthPx, drawHeightPx);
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
      0.78,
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
      canvas.width = THUMB_WIDTH_PX;
      canvas.height = THUMB_HEIGHT_PX;
      const ctx = canvas.getContext("2d");
      if (ctx === null) return null;
      drawCover(ctx, bitmap, bitmap.width, bitmap.height);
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
        canvas.width = THUMB_WIDTH_PX;
        canvas.height = THUMB_HEIGHT_PX;
        const ctx = canvas.getContext("2d");
        if (ctx === null) {
          finish(null);
          return;
        }
        drawCover(ctx, video, video.videoWidth, video.videoHeight);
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
