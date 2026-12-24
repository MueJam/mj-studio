import type { BrowserPersistence } from "../projects/persistence";
import type { StudioProjectDocument } from "../projects/project-migrations";
import type { StudioMediaBinItem } from "../viewport/types";

export class EditorAssetUrls {
  private readonly urls = new Set<string>();

  public create(bytes: Uint8Array, mimeType: string): string | null {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: mimeType }));
    this.urls.add(url);
    return url;
  }

  public createFromBlob(blob: Blob): string | null {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
    const url = URL.createObjectURL(blob);
    this.urls.add(url);
    return url;
  }

  public revokeAll(): void {
    if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") {
      this.urls.clear();
      return;
    }
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  private async hydrateOne(
    persistence: BrowserPersistence,
    projectId: string,
    item: StudioMediaBinItem,
  ): Promise<StudioMediaBinItem> {
    if (item.assetId === undefined || item.kind === "audio" || item.kind === "caption") return item;
    const thumbBytes = await persistence.assetStore.readAssetFile(projectId, item.assetId, "thumb");
    const thumbUrl = thumbBytes === null ? null : this.create(thumbBytes, "image/webp");
    const origBytes = await persistence.assetStore.readOriginal(projectId, item.assetId);
    const fallbackMime = item.kind === "image" ? "image/png" : "video/mp4";
    const sourceBlob =
      origBytes === null
        ? null
        : new Blob([origBytes.slice()], { type: item.mimeType || fallbackMime });
    const sourceUrl = sourceBlob === null ? null : this.createFromBlob(sourceBlob);
    return {
      ...item,
      ...(thumbUrl !== null ? { thumbnailUrl: thumbUrl } : {}),
      ...(sourceUrl !== null ? { sourceUrl } : {}),
      ...(sourceBlob !== null ? { sourceBlob } : {}),
    };
  }

  public async hydrate(
    persistence: BrowserPersistence,
    doc: StudioProjectDocument,
  ): Promise<StudioProjectDocument> {
    const binItems: StudioMediaBinItem[] = [];
    for (const item of doc.binItems) {
      binItems.push(await this.hydrateOne(persistence, doc.id, item));
    }
    return { ...doc, binItems };
  }
}
