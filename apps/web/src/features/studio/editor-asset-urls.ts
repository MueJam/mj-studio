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

  public revokeAll(): void {
    if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") {
      this.urls.clear();
      return;
    }
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  public async hydrate(
    persistence: BrowserPersistence,
    doc: StudioProjectDocument,
  ): Promise<StudioProjectDocument> {
    const binItems: StudioMediaBinItem[] = [];
    for (const item of doc.binItems) {
      if (item.assetId === undefined || item.kind === "audio" || item.kind === "caption") {
        binItems.push(item);
        continue;
      }
      const thumbBytes = await persistence.assetStore.readAssetFile(doc.id, item.assetId, "thumb");
      const url = thumbBytes === null ? null : this.create(thumbBytes, "image/webp");
      binItems.push(url === null ? item : { ...item, thumbnailUrl: url });
    }
    return { ...doc, binItems };
  }
}
