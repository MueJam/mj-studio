import type { Transaction } from "@muejam/sdk";
import { type BrowserPersistence, openBrowserPersistence } from "../projects/persistence";
import {
  parseLegacyLocalStorageProject,
  type StudioProjectDocument,
  stripRuntimeFields,
} from "../projects/project-migrations";
import {
  createSeedProject,
  type ProjectSummary,
  summarizeProject,
} from "../projects/project-model";
import { materializeTimelineModel } from "../timeline/materialize";
import { EditorAssetUrls } from "./editor-asset-urls";
import type { EditorSnapshot, StudioEditorStoreDeps } from "./editor-store-types";
import { TimelineKernelBridge } from "./timeline-kernel-bridge";

const LEGACY_STORAGE_KEY = "muejam:studio-project-v1";
const ACTIVE_PROJECT_STORAGE_KEY = "muejam:studio:active-project";

function detectInitialStorageLabel(): "opfs" | "memory" {
  if (typeof navigator === "undefined") return "memory";
  const storage = (navigator as { storage?: { getDirectory?: () => unknown } }).storage;
  return typeof storage?.getDirectory === "function" ? "opfs" : "memory";
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export class StudioEditorStoreBase {
  protected readonly deps: StudioEditorStoreDeps;
  protected readonly now: () => number;
  protected readonly legacyStorage: Pick<Storage, "getItem" | "removeItem"> | null;
  protected readonly activeStorage: Pick<Storage, "getItem" | "setItem"> | null;
  protected readonly assetUrls = new EditorAssetUrls();
  protected snapshot: EditorSnapshot;
  protected persistence: BrowserPersistence | null = null;
  protected persistChain: Promise<void> = Promise.resolve();
  protected readonly kernel: TimelineKernelBridge;
  protected lastTransaction: Transaction | null = null;
  private projectOpChain: Promise<void> = Promise.resolve();
  private persistVersion = 0;
  protected disposed = false;
  private readonly openPersistence: () => Promise<BrowserPersistence>;
  private readonly subscribers = new Set<() => void>();
  private initPromise: Promise<void> | null = null;
  private projectCounter = 0;
  private itemCounter = 0;

  public constructor(deps: StudioEditorStoreDeps = {}) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.openPersistence = deps.openPersistence ?? (() => openBrowserPersistence(this.now));
    this.kernel = new TimelineKernelBridge(deps.kernelPortFactory);
    const storage = safeLocalStorage();
    this.legacyStorage = deps.legacyStorage !== undefined ? deps.legacyStorage : storage;
    this.activeStorage =
      deps.activeProjectStorage !== undefined ? deps.activeProjectStorage : storage;
    const seed = deps.initialProject ?? createSeedProject(this.now());
    this.snapshot = {
      storageLabel: detectInitialStorageLabel(),
      projects: [summarizeProject(seed)],
      project: seed,
      filterText: "",
      sortKey: "recent",
      imports: [],
      notice: null,
      saveState: "saved",
      kernelKind: "memory",
      timelineRev: 0,
      canUndo: false,
      canRedo: false,
    };
  }

  public readonly getSnapshot = (): EditorSnapshot => this.snapshot;

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  };

  protected setSnapshot(patch: Partial<EditorSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.subscribers) listener();
  }

  public updateBinItemLocalState(
    itemId: string,
    patch: Partial<StudioProjectDocument["binItems"][number]>,
  ): void {
    const nextBin = this.snapshot.project.binItems.map((item) =>
      item.id === itemId ? { ...item, ...patch } : item,
    );
    this.setSnapshot({ project: { ...this.snapshot.project, binItems: nextBin } });
  }

  protected newProjectId(): string {
    if (this.deps.createProjectId !== undefined) return this.deps.createProjectId();
    this.projectCounter += 1;
    return `project-${this.now().toString(36)}-${this.projectCounter}`;
  }

  protected newItemId(): string {
    const existing = new Set(this.snapshot.project.binItems.map((item) => item.id));
    let candidate = "";
    do {
      this.itemCounter += 1;
      candidate = `import-${this.now().toString(36)}-${this.itemCounter}`;
    } while (existing.has(candidate));
    return candidate;
  }

  protected upsertSummary(
    summary: ProjectSummary,
    existing: readonly ProjectSummary[],
  ): ProjectSummary[] {
    const rest = existing.filter((candidate) => candidate.id !== summary.id);
    return [summary, ...rest].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  private readActiveProjectId(): string | null {
    try {
      return this.activeStorage?.getItem(ACTIVE_PROJECT_STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  protected rememberActiveProjectId(id: string): void {
    try {
      this.activeStorage?.setItem(ACTIVE_PROJECT_STORAGE_KEY, id);
    } catch {
      // Storage may be unavailable in private mode; project still persists in OPFS.
    }
  }

  public initialize(): Promise<void> {
    if (this.initPromise === null) this.initPromise = this.initializeInternal();
    return this.initPromise;
  }

  private async readLegacyProject(nowMs: number): Promise<StudioProjectDocument | null> {
    const legacyRaw = this.legacyStorage?.getItem(LEGACY_STORAGE_KEY) ?? null;
    if (legacyRaw === null) return null;
    const migrated = await parseLegacyLocalStorageProject(legacyRaw, "launch-reel", nowMs);
    if (migrated !== null) this.legacyStorage?.removeItem(LEGACY_STORAGE_KEY);
    return migrated;
  }

  private async initializeEmptyRepository(
    persistence: BrowserPersistence,
    nowMs: number,
  ): Promise<void> {
    const migrated = await this.readLegacyProject(nowMs);
    if (migrated !== null) {
      await persistence.repository.save(stripRuntimeFields(migrated));
      const hydrated = await this.assetUrls.hydrate(persistence, migrated);
      this.setSnapshot({
        storageLabel: persistence.storageLabel,
        projects: [summarizeProject(migrated)],
        project: hydrated,
        saveState: "saved",
      });
      return;
    }
    await persistence.repository.save(stripRuntimeFields(this.snapshot.project));
    if (persistence.storageLabel !== this.snapshot.storageLabel) {
      this.setSnapshot({ storageLabel: persistence.storageLabel });
    }
  }

  private async openSavedProject(
    persistence: BrowserPersistence,
    summaries: readonly ProjectSummary[],
  ): Promise<void> {
    const activeId = this.readActiveProjectId();
    const chosen = summaries.find((summary) => summary.id === activeId) ?? summaries[0];
    if (chosen === undefined) return;
    const loaded = await persistence.repository.load(chosen.id);
    if (loaded === null) {
      this.setSnapshot({
        storageLabel: persistence.storageLabel,
        projects: summaries,
        notice: { tone: "error", message: "Could not open the saved project." },
      });
      return;
    }
    this.assetUrls.revokeAll();
    const hydrated = await this.assetUrls.hydrate(persistence, loaded);
    this.setSnapshot({
      storageLabel: persistence.storageLabel,
      projects: summaries,
      project: hydrated,
      saveState: "saved",
      notice: null,
    });
  }

  private async initializeInternal(): Promise<void> {
    const persistence = await this.openPersistence();
    this.persistence = persistence;
    const summaries = await persistence.repository.list();
    if (summaries.length === 0) {
      await this.initializeEmptyRepository(persistence, this.now());
    } else {
      await this.openSavedProject(persistence, summaries);
    }
    await this.refreshKernelState();
  }

  protected async refreshKernelState(): Promise<void> {
    const doc = this.snapshot.project;
    const timeline = materializeTimelineModel(doc.timeline, doc.binItems);
    try {
      const port = await this.kernel.ensure(doc.id, timeline, doc.binItems);
      const current = this.snapshot.project;
      this.setSnapshot({
        ...(current.id === doc.id ? { project: { ...current, timeline } } : {}),
        kernelKind: port.kind,
        timelineRev: port.snapshotRev(),
        canUndo: port.canUndo(),
        canRedo: port.canRedo(),
      });
    } catch {
      this.setSnapshot({ kernelKind: "memory", timelineRev: 0, canUndo: false, canRedo: false });
    }
  }

  protected runProjectOperation<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.projectOpChain.then(
      () => operation(),
      () => operation(),
    );
    this.projectOpChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  protected async ensurePersistence(): Promise<BrowserPersistence> {
    await this.initialize();
    if (this.persistence === null) throw new Error("Project storage is unavailable.");
    return this.persistence;
  }

  protected commitDocument(
    nextDoc: StudioProjectDocument,
    persist: boolean,
    options: { readonly keepKernel?: boolean } = {},
  ): void {
    const summary = summarizeProject(nextDoc);
    const projects = this.upsertSummary(summary, this.snapshot.projects);
    const resetFlags =
      options.keepKernel === true ? {} : { timelineRev: 0, canUndo: false, canRedo: false };
    if (options.keepKernel !== true) this.kernel.reset();
    this.setSnapshot({
      project: nextDoc,
      projects,
      notice: null,
      saveState: persist ? "saving" : this.snapshot.saveState,
      ...resetFlags,
    });
    if (persist) void this.queuePersist(nextDoc);
  }

  protected queuePersist(doc: StudioProjectDocument): Promise<void> {
    const persistence = this.persistence;
    if (persistence === null) return Promise.resolve();
    const stripped = stripRuntimeFields(doc);
    const version = ++this.persistVersion;
    const run = this.persistChain.then(async () => {
      try {
        await persistence.repository.save(stripped);
        if (version === this.persistVersion && this.snapshot.project.id === doc.id) {
          this.setSnapshot({ saveState: "saved" });
        }
      } catch {
        if (version === this.persistVersion && this.snapshot.project.id === doc.id) {
          this.setSnapshot({
            saveState: "error",
            notice: { tone: "error", message: "Could not save project locally." },
          });
        }
      }
    });
    this.persistChain = run;
    return run;
  }

  public dispose(): void {
    this.disposed = true;
    this.kernel.reset();
    this.assetUrls.revokeAll();
    this.subscribers.clear();
  }
}
