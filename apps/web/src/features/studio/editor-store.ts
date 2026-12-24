import { prepareImportedMedia } from "../media-bin/import-media";
import { MAX_IMPORT_BATCH_FILES } from "../media-bin/media-kinds";
import type { BrowserPersistence } from "../projects/persistence";
import {
  MAX_PROJECT_IMPORT_BYTES,
  parseProjectImport,
  type StudioProjectDocument,
  serializeProjectDocument,
  stripRuntimeFields,
} from "../projects/project-migrations";
import {
  addImportedMediaToProject,
  type BinSortKey,
  createEmptyProject,
  removeBinItemFromProject,
  summarizeProject,
} from "../projects/project-model";
import type { StudioMediaBinItem } from "../viewport/types";
import { StudioEditorStoreTimeline } from "./editor-store-timeline";
import type { ImportTaskStatus, StudioEditorStoreDeps } from "./editor-store-types";

export type {
  EditorNotice,
  EditorSnapshot,
  ImportTaskState,
  ImportTaskStatus,
  StudioEditorStoreDeps,
} from "./editor-store-types";

export class StudioEditorStore extends StudioEditorStoreTimeline {
  public constructor(deps: StudioEditorStoreDeps = {}) {
    super(deps);
  }

  public createProject(title = "Untitled project"): Promise<string> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const id = this.newProjectId();
      const doc = createEmptyProject(id, title, this.now());
      this.assetUrls.revokeAll();
      this.rememberActiveProjectId(id);
      const projects = this.upsertSummary(summarizeProject(doc), this.snapshot.projects);
      this.setSnapshot({
        project: doc,
        projects,
        notice: { tone: "info", message: "Created a new project." },
        saveState: "saving",
      });
      await this.queuePersist(doc);
      await this.refreshKernelState();
      return id;
    });
  }

  public switchProject(id: string): Promise<void> {
    return this.runProjectOperation(async () => {
      const persistence = await this.ensurePersistence();
      if (id === this.snapshot.project.id) return;
      await this.persistChain;
      const loaded = await persistence.repository.load(id);
      if (loaded === null) {
        this.setSnapshot({ notice: { tone: "error", message: "Could not open that project." } });
        return;
      }
      this.assetUrls.revokeAll();
      const hydrated = await this.assetUrls.hydrate(persistence, loaded);
      this.rememberActiveProjectId(id);
      this.setSnapshot({
        project: hydrated,
        projects: this.upsertSummary(summarizeProject(loaded), this.snapshot.projects),
        notice: null,
        saveState: "saved",
      });
      await this.refreshKernelState();
    });
  }

  public renameCurrentProject(rawTitle: string): Promise<void> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const title = rawTitle.trim().slice(0, 80) || "Untitled project";
      if (title === this.snapshot.project.title) return;
      this.commitDocument({ ...this.snapshot.project, title, updatedAtMs: this.now() }, true, {
        keepKernel: true,
      });
      await this.persistChain;
    });
  }

  public deleteCurrentProject(): Promise<boolean> {
    return this.runProjectOperation(async () => {
      const persistence = await this.ensurePersistence();
      if (this.snapshot.projects.length <= 1) {
        this.setSnapshot({
          notice: { tone: "error", message: "Keep at least one project before deleting." },
        });
        return false;
      }
      const current = this.snapshot.project;
      await this.persistChain;
      await persistence.repository.delete(current.id);
      await persistence.assetStore.clearProject(current.id);
      const remaining = this.snapshot.projects.filter((p) => p.id !== current.id);
      const nextSummary = remaining[0];
      if (nextSummary === undefined) return false;
      let nextDoc = await persistence.repository.load(nextSummary.id);
      if (nextDoc === null) {
        nextDoc = createEmptyProject(nextSummary.id, nextSummary.title, this.now());
        await persistence.repository.save(stripRuntimeFields(nextDoc));
      }
      this.assetUrls.revokeAll();
      const hydrated = await this.assetUrls.hydrate(persistence, nextDoc);
      this.rememberActiveProjectId(nextSummary.id);
      this.setSnapshot({
        project: hydrated,
        projects: this.upsertSummary(summarizeProject(nextDoc), remaining),
        notice: { tone: "info", message: "Project deleted." },
        saveState: "saved",
      });
      await this.refreshKernelState();
      return true;
    });
  }

  public async importProjectJson(raw: string): Promise<boolean> {
    const parsed = await parseProjectImport(raw);
    if (!parsed.ok) {
      this.setSnapshot({ notice: { tone: "error", message: parsed.message } });
      return false;
    }
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const nowMs = this.now();
      const id = this.newProjectId();
      const doc: StudioProjectDocument = {
        ...parsed.project,
        id,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      this.assetUrls.revokeAll();
      this.rememberActiveProjectId(id);
      const projects = this.upsertSummary(summarizeProject(doc), this.snapshot.projects);
      this.setSnapshot({
        project: doc,
        projects,
        notice: { tone: "info", message: "Project imported." },
        saveState: "saving",
      });
      await this.queuePersist(doc);
      await this.refreshKernelState();
      return true;
    });
  }

  public async importProjectFile(file: File): Promise<boolean> {
    if (file.size > MAX_PROJECT_IMPORT_BYTES) {
      this.setSnapshot({
        notice: { tone: "error", message: "Project file is too large to import." },
      });
      return false;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      this.setSnapshot({ notice: { tone: "error", message: "Could not read that project file." } });
      return false;
    }
    return this.importProjectJson(text);
  }

  public exportProjectJson(): Promise<string> {
    return serializeProjectDocument(this.snapshot.project);
  }

  public async importFiles(files: readonly File[]): Promise<void> {
    const persistence = await this.ensurePersistence();
    if (files.length === 0) return;
    if (files.length > MAX_IMPORT_BATCH_FILES) {
      this.setSnapshot({
        notice: {
          tone: "error",
          message: `Import at most ${MAX_IMPORT_BATCH_FILES} files at a time.`,
        },
      });
      return;
    }
    const batchProjectId = this.snapshot.project.id;
    const stamp = this.now();
    const batch = files.map((file, index) => ({
      file,
      task: {
        id: `task-${stamp}-${index}`,
        projectId: batchProjectId,
        fileName: file.name,
        state: "queued" as const,
      },
    }));
    this.setSnapshot({
      imports: [...this.snapshot.imports, ...batch.map((entry) => entry.task)],
      notice: null,
    });
    for (const entry of batch) {
      await this.importOneFile(entry.file, entry.task.id, batchProjectId, persistence);
    }
  }

  private withPreviewUrls(
    prepared: Awaited<ReturnType<typeof prepareImportedMedia>>,
    file: File,
  ): StudioMediaBinItem {
    const thumbnailUrl =
      prepared.thumbnailBytes === null
        ? null
        : this.assetUrls.create(prepared.thumbnailBytes, "image/webp");
    const visual = prepared.item.kind === "video" || prepared.item.kind === "image";
    const sourceUrl = visual ? this.assetUrls.createFromBlob(file) : null;
    return {
      ...prepared.item,
      ...(thumbnailUrl !== null ? { thumbnailUrl } : {}),
      ...(sourceUrl !== null ? { sourceUrl } : {}),
      ...(visual ? { sourceBlob: file } : {}),
    };
  }

  private async cleanupOrphanAsset(
    projectId: string,
    item: StudioMediaBinItem,
    persistence: BrowserPersistence,
  ): Promise<void> {
    if (item.assetId !== undefined) {
      await persistence.assetStore.deleteAsset(projectId, item.assetId);
    }
  }

  private commitPreparedImport(
    targetProjectId: string,
    item: StudioMediaBinItem,
    persistence: BrowserPersistence,
  ): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.persistChain;
      if (!this.snapshot.projects.some((project) => project.id === targetProjectId)) {
        await this.cleanupOrphanAsset(targetProjectId, item, persistence);
        return false;
      }
      if (this.snapshot.project.id === targetProjectId) {
        const nextDoc = addImportedMediaToProject(this.snapshot.project, item, this.now());
        this.commitDocument(nextDoc, true);
        await this.persistChain;
        await this.refreshKernelState();
        return true;
      }
      const loaded = await persistence.repository.load(targetProjectId);
      if (loaded === null) {
        await this.cleanupOrphanAsset(targetProjectId, item, persistence);
        return false;
      }
      const nextTarget = addImportedMediaToProject(loaded, item, this.now());
      await persistence.repository.save(stripRuntimeFields(nextTarget));
      this.setSnapshot({
        projects: this.upsertSummary(summarizeProject(nextTarget), this.snapshot.projects),
      });
      return true;
    });
  }

  private async importOneFile(
    file: File,
    taskId: string,
    targetProjectId: string,
    persistence: BrowserPersistence,
  ): Promise<void> {
    this.updateTask(taskId, { state: "ingesting" });
    try {
      const prepare = this.deps.prepareMedia ?? prepareImportedMedia;
      const prepared = await prepare({
        file,
        projectId: targetProjectId,
        itemId: this.newItemId(),
        assetStore: persistence.assetStore,
      });
      const applied = await this.commitPreparedImport(
        targetProjectId,
        this.withPreviewUrls(prepared, file),
        persistence,
      );
      if (!applied) {
        this.updateTask(taskId, {
          state: "error",
          message: "Project changed or deleted during import.",
        });
        return;
      }
      this.updateTask(taskId, { state: "done" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed.";
      this.updateTask(taskId, { state: "error", message });
      this.setSnapshot({ notice: { tone: "error", message } });
    }
  }

  private updateTask(taskId: string, patch: Partial<ImportTaskStatus>): void {
    const imports = this.snapshot.imports.map((task) =>
      task.id === taskId ? { ...task, ...patch } : task,
    );
    this.setSnapshot({ imports });
  }

  public removeBinItem(itemId: string): Promise<void> {
    return this.runProjectOperation(async () => {
      const persistence = await this.ensurePersistence();
      const doc = this.snapshot.project;
      const removed = doc.binItems.find((item) => item.id === itemId);
      if (removed === undefined) return;
      const next = removeBinItemFromProject(doc, itemId);
      const stillReferenced = next.binItems.some(
        (item) => removed.assetId !== undefined && item.assetId === removed.assetId,
      );
      this.commitDocument({ ...next, updatedAtMs: this.now() }, true);
      await this.persistChain;
      if (!stillReferenced && removed.assetId !== undefined) {
        await persistence.assetStore.deleteAsset(doc.id, removed.assetId);
      }
      await this.refreshKernelState();
    });
  }

  public readonly setFilterText = (filterText: string): void => {
    if (filterText === this.snapshot.filterText) return;
    this.setSnapshot({ filterText: filterText.slice(0, 80) });
  };

  public readonly setSortKey = (sortKey: BinSortKey): void => {
    if (sortKey === this.snapshot.sortKey) return;
    this.setSnapshot({ sortKey });
  };

  public clearNotice(): void {
    if (this.snapshot.notice === null) return;
    this.setSnapshot({ notice: null });
  }
}
