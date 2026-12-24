import { isNotFoundError, type OpfsDirectoryHandleLike, type OpfsFileHandle } from "./opfs-ports";
import {
  parseStoredProject,
  type StudioProjectDocument,
  serializeProjectDocument,
} from "./project-migrations";
import type { ProjectSummary } from "./project-model";
import { summarizeProject } from "./project-model";

export interface ProjectRepository {
  list(): Promise<ProjectSummary[]>;
  load(id: string): Promise<StudioProjectDocument | null>;
  save(doc: StudioProjectDocument): Promise<void>;
  delete(id: string): Promise<void>;
}

const PROJECTS_DIR = "projects";
const ROOT_DIR = "muejam-studio";
const SAFE_PROJECT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;

async function readText(handle: OpfsFileHandle): Promise<string> {
  const file = await handle.getFile();
  return file.text();
}

async function writeText(dir: OpfsDirectoryHandleLike, name: string, text: string): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort?.();
    throw error;
  }
}

async function openProjectDirectory(
  root: OpfsDirectoryHandleLike,
): Promise<OpfsDirectoryHandleLike> {
  const appDir = await root.getDirectoryHandle(ROOT_DIR, { create: true });
  return appDir.getDirectoryHandle(PROJECTS_DIR, { create: true });
}

export class OpfsProjectRepository implements ProjectRepository {
  private readonly dir: OpfsDirectoryHandleLike;
  private readonly nowMs: () => number;

  private constructor(dir: OpfsDirectoryHandleLike, nowMs: () => number) {
    this.dir = dir;
    this.nowMs = nowMs;
  }

  static async open(
    root: OpfsDirectoryHandleLike,
    nowMs: () => number = Date.now,
  ): Promise<OpfsProjectRepository> {
    return new OpfsProjectRepository(await openProjectDirectory(root), nowMs);
  }

  async list(): Promise<ProjectSummary[]> {
    if (this.dir.entries === undefined) return [];
    const summaries: ProjectSummary[] = [];
    for await (const [name, handle] of this.dir.entries()) {
      if (!name.endsWith(".json") || !("getFile" in handle)) continue;
      const id = name.slice(0, -".json".length);
      try {
        const raw = await readText(handle);
        const doc = await parseStoredProject(raw, id, this.nowMs());
        if (doc !== null && doc.id === id) summaries.push(summarizeProject(doc));
      } catch {
        // Corrupt or unreadable project files must never block opening other projects.
      }
    }
    return summaries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  async load(id: string): Promise<StudioProjectDocument | null> {
    if (!SAFE_PROJECT_ID_RE.test(id)) return null;
    try {
      const handle = await this.dir.getFileHandle(`${id}.json`, { create: false });
      const raw = await readText(handle);
      return await parseStoredProject(raw, id, this.nowMs());
    } catch (error) {
      if (isNotFoundError(error)) return null;
      return null;
    }
  }

  async save(doc: StudioProjectDocument): Promise<void> {
    if (!SAFE_PROJECT_ID_RE.test(doc.id)) throw new Error("Invalid project id.");
    await writeText(this.dir, `${doc.id}.json`, await serializeProjectDocument(doc));
  }

  async delete(id: string): Promise<void> {
    if (!SAFE_PROJECT_ID_RE.test(id)) return;
    try {
      await this.dir.removeEntry(`${id}.json`);
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
  }
}

export class MemoryProjectRepository implements ProjectRepository {
  private readonly store = new Map<string, string>();
  private readonly nowMs: () => number;

  constructor(nowMs: () => number = Date.now) {
    this.nowMs = nowMs;
  }

  async list(): Promise<ProjectSummary[]> {
    const summaries: ProjectSummary[] = [];
    for (const [id, raw] of this.store) {
      const doc = await parseStoredProject(raw, id, this.nowMs());
      if (doc !== null) summaries.push(summarizeProject(doc));
    }
    return summaries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  async load(id: string): Promise<StudioProjectDocument | null> {
    const raw = this.store.get(id);
    return raw === undefined ? null : await parseStoredProject(raw, id, this.nowMs());
  }

  async save(doc: StudioProjectDocument): Promise<void> {
    this.store.set(doc.id, await serializeProjectDocument(doc));
  }

  async delete(id: string): Promise<void> {
    this.store.delete(id);
  }
}
