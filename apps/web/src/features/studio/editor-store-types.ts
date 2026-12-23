import type { prepareImportedMedia } from "../media-bin/import-media";
import type { BrowserPersistence } from "../projects/persistence";
import type { StudioProjectDocument } from "../projects/project-migrations";
import type { BinSortKey, ProjectSummary } from "../projects/project-model";

export type ImportTaskState = "queued" | "ingesting" | "done" | "error";

export interface ImportTaskStatus {
  readonly id: string;
  readonly projectId: string;
  readonly fileName: string;
  readonly state: ImportTaskState;
  readonly message?: string;
}

export interface EditorNotice {
  readonly tone: "info" | "error";
  readonly message: string;
}

export interface EditorSnapshot {
  readonly storageLabel: "opfs" | "memory";
  readonly projects: readonly ProjectSummary[];
  readonly project: StudioProjectDocument;
  readonly filterText: string;
  readonly sortKey: BinSortKey;
  readonly imports: readonly ImportTaskStatus[];
  readonly notice: EditorNotice | null;
  readonly saveState: "saved" | "saving" | "error";
}

export interface StudioEditorStoreDeps {
  readonly openPersistence?: () => Promise<BrowserPersistence>;
  readonly prepareMedia?: typeof prepareImportedMedia;
  readonly now?: () => number;
  readonly createProjectId?: () => string;
  readonly legacyStorage?: Pick<Storage, "getItem" | "removeItem"> | null;
  readonly activeProjectStorage?: Pick<Storage, "getItem" | "setItem"> | null;
}
