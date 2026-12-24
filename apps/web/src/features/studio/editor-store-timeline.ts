import { type ComponentDefinition, MAX_FLICKS_INT53, validateComponentLibrary } from "@muejam/sdk";
import { nextBookmarkColorIndex } from "../timeline/timeline-bookmarks";
import {
  buildClipboardEntry,
  readTimelineClipboard,
  writeTimelineClipboard,
} from "../timeline/timeline-clipboard";
import { clampTimelineFlicks, findClipLocation } from "../timeline/timeline-queries";
import type { TimelineBookmark } from "../timeline/types";
import { StudioEditorStoreClipProps } from "./editor-store-clip-props";
import {
  buildBinTimelineInsertPlan,
  buildPastePlan,
  configurePasteBuilder,
} from "./timeline-paste-plan";

export type { TrackStatePatch } from "./editor-store-clip-props";

export class StudioEditorStoreTimeline extends StudioEditorStoreClipProps {
  private bookmarkCounter = 0;

  public copyClipAction(clip: string): boolean {
    const location = findClipLocation(this.snapshot.project.timeline, clip);
    if (location === null) return false;
    writeTimelineClipboard(
      [buildClipboardEntry(location.track, location.item)],
      location.item.startFlicks,
    );
    return true;
  }

  public async cutClipAction(clip: string): Promise<boolean> {
    const location = findClipLocation(this.snapshot.project.timeline, clip);
    if (location === null) return false;
    // Gaps are not copyable clip references: cutting one simply closes it.
    if (location.item.kind !== "clip") return this.rippleDeleteClipAction(clip);
    if (!this.copyClipAction(clip)) return false;
    return this.liftDeleteClipAction(clip);
  }

  public pasteClipboardAction(atFlicks: number): Promise<boolean> {
    const payload = readTimelineClipboard();
    if (payload === null || payload.entries.length === 0) return Promise.resolve(false);
    const plan = buildPastePlan(this.snapshot.project.timeline, payload, atFlicks);
    if (plan.ops.length === 0) return Promise.resolve(false);
    return this.executeKernelEdit({
      label: "apply_command_cbor",
      configure: (builder) => configurePasteBuilder(builder, plan),
      mutate: (port) => port.insertClipsBatch(plan.ops, this.snapshot.project.binItems),
      hints: plan.hints,
    });
  }

  public addBinItemToTimelineAction(
    binItemId: string,
    startFlicks?: number,
    targetTrackId?: string,
  ): Promise<boolean> {
    const doc = this.snapshot.project;
    const binItem = doc.binItems.find((item) => item.id === binItemId);
    if (binItem === undefined) return Promise.resolve(false);
    const plan = buildBinTimelineInsertPlan(doc.timeline, binItem, startFlicks, targetTrackId);
    if (plan === null) return Promise.resolve(false);
    return this.executeKernelEdit({
      label: "insert_clip",
      configure: (builder) => builder.addClip(plan.spec),
      mutate: (port) => port.insertClipsBatch([plan.op], doc.binItems),
      hints: plan.hints,
    });
  }

  public addBookmarkAction(flicks: number, label?: string): Promise<string | null> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const doc = this.snapshot.project;
      const safeFlicks = clampTimelineFlicks(flicks, MAX_FLICKS_INT53);
      this.bookmarkCounter += 1;
      const bookmarkId = `bm-${this.now().toString(36)}-${this.bookmarkCounter}`;
      const existingBookmarks = doc.bookmarks ?? [];
      const bookmark: TimelineBookmark = {
        id: bookmarkId,
        flicks: safeFlicks,
        colorIndex: nextBookmarkColorIndex(existingBookmarks),
        ...(label !== undefined && label.trim().length > 0
          ? { label: label.trim().slice(0, 80) }
          : {}),
      };
      const nextDoc = {
        ...doc,
        bookmarks: [...(doc.bookmarks ?? []), bookmark],
        updatedAtMs: this.now(),
      };
      this.commitDocument(nextDoc, true, { keepKernel: true });
      await this.persistChain;
      return bookmarkId;
    });
  }

  public saveComponentsAction(components: readonly ComponentDefinition[]): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const validation = validateComponentLibrary(components);
      if (!validation.ok) {
        this.setSnapshot({
          notice: {
            tone: "error",
            message: validation.errors[0] ?? "Component library is invalid.",
          },
        });
        return false;
      }
      const doc = this.snapshot.project;
      const nextDoc = {
        ...doc,
        components: components.map((component) => component),
        updatedAtMs: this.now(),
      };
      this.commitDocument(nextDoc, true, { keepKernel: true });
      await this.persistChain;
      return true;
    });
  }

  public removeBookmarkAction(bookmarkId: string): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const doc = this.snapshot.project;
      const nextBookmarks = (doc.bookmarks ?? []).filter((entry) => entry.id !== bookmarkId);
      if (nextBookmarks.length === (doc.bookmarks ?? []).length) return false;
      this.commitDocument({ ...doc, bookmarks: nextBookmarks, updatedAtMs: this.now() }, true, {
        keepKernel: true,
      });
      await this.persistChain;
      return true;
    });
  }
}
