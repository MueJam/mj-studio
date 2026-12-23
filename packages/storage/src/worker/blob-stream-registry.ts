import { StorageError } from "../errors";
import {
  type BlobWriteChunk,
  type IBlobWriteStream,
  MAX_OPEN_STREAMS_PER_PROJECT,
  type ProjectId,
} from "../types";

interface ActiveStreamEntry {
  readonly projectId: ProjectId;
  readonly stream: IBlobWriteStream;
  readonly writer: WritableStreamDefaultWriter<BlobWriteChunk>;
}

/**
 * Tracks active cross-worker streaming OPFS writes (`T-012` proxies, `T-018` exports),
 * enforcing per-project ownership, open-stream bounds, and clean teardown on `close_project`/`disposeAll`.
 */
export class BlobStreamRegistry {
  private readonly entries = new Map<string, ActiveStreamEntry>();
  private seq = 0;

  private countForProject(projectId: ProjectId): number {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.projectId === projectId) {
        count += 1;
      }
    }
    return count;
  }

  assertCanOpen(projectId: ProjectId): void {
    if (this.countForProject(projectId) >= MAX_OPEN_STREAMS_PER_PROJECT) {
      throw new StorageError(
        "LOCK_HELD",
        `Project '${projectId}' reached MAX_OPEN_STREAMS_PER_PROJECT (${MAX_OPEN_STREAMS_PER_PROJECT}).`,
      );
    }
  }

  register(projectId: ProjectId, stream: IBlobWriteStream): string {
    this.assertCanOpen(projectId);
    this.seq += 1;
    const streamId = `stream_${this.seq}`;
    const writer = stream.writable.getWriter();
    this.entries.set(streamId, { projectId, stream, writer });
    return streamId;
  }

  private getOwned(projectId: ProjectId, streamId: string): ActiveStreamEntry {
    const entry = this.entries.get(streamId);
    if (entry === undefined || entry.projectId !== projectId) {
      throw new StorageError(
        "STREAM_NOT_FOUND",
        `Stream '${streamId}' not found for project '${projectId}'.`,
      );
    }
    return entry;
  }

  async writeChunk(
    projectId: ProjectId,
    streamId: string,
    position: number,
    data: Uint8Array,
  ): Promise<void> {
    const entry = this.getOwned(projectId, streamId);
    await entry.writer.write({ type: "write", position, data });
  }

  async commit(projectId: ProjectId, streamId: string): Promise<void> {
    const entry = this.getOwned(projectId, streamId);
    this.entries.delete(streamId);
    try {
      await entry.writer.close();
      await entry.stream.commit();
    } catch (err) {
      await entry.stream.abort();
      throw err;
    } finally {
      entry.writer.releaseLock();
    }
  }

  async abort(projectId: ProjectId, streamId: string): Promise<void> {
    const entry = this.getOwned(projectId, streamId);
    this.entries.delete(streamId);
    try {
      await entry.stream.abort();
    } finally {
      entry.writer.releaseLock();
    }
  }

  async abortAllForProject(projectId: ProjectId): Promise<void> {
    const ids: string[] = [];
    for (const [id, entry] of this.entries.entries()) {
      if (entry.projectId === projectId) {
        ids.push(id);
      }
    }
    let firstErr: unknown;
    for (const id of ids) {
      const entry = this.entries.get(id);
      if (entry === undefined) continue;
      this.entries.delete(id);
      try {
        await entry.stream.abort();
      } catch (err) {
        firstErr ??= err;
      } finally {
        entry.writer.releaseLock();
      }
    }
    if (firstErr !== undefined) {
      throw firstErr;
    }
  }

  async abortAll(): Promise<void> {
    const all = [...this.entries.values()];
    this.entries.clear();
    let firstErr: unknown;
    for (const entry of all) {
      try {
        await entry.stream.abort();
      } catch (err) {
        firstErr ??= err;
      } finally {
        entry.writer.releaseLock();
      }
    }
    if (firstErr !== undefined) {
      throw firstErr;
    }
  }
}
