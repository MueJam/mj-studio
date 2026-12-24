type ImageEntry =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "ready"; readonly image: HTMLImageElement };

const imageCache = new Map<string, ImageEntry>();
const readyListeners = new Set<() => void>();

/** Subscribe the timeline engine to async artwork loads so the static canvas redraws once. */
export function subscribeArtworkReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export function notifyArtworkReady(): void {
  for (const listener of readyListeners) listener();
}

/**
 * Small, allocation-light poster cache for timeline filmstrips. Images load once per blob URL;
 * callers simply receive `null` while loading and redraw when the ready listener fires.
 */
export function getArtworkImage(url: string): HTMLImageElement | null {
  const existing = imageCache.get(url);
  if (existing !== undefined) return existing.state === "ready" ? existing.image : null;
  if (typeof Image === "undefined") return null;
  imageCache.set(url, { state: "loading" });
  const image = new Image();
  image.decoding = "async";
  image.onload = () => {
    imageCache.set(url, { state: "ready", image });
    notifyArtworkReady();
  };
  image.onerror = () => {
    imageCache.set(url, { state: "failed" });
    notifyArtworkReady();
  };
  image.src = url;
  return null;
}
