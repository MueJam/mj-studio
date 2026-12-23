import { StreamingSha256 } from "../../src/asr/sha256";
import type {
  CachedModelEntry,
  IAsrCacheWriteHandle,
  IAsrModelCacheStore,
} from "../../src/asr/types";

export class InMemoryModelCacheStore implements IAsrModelCacheStore {
  public readonly files = new Map<string, Uint8Array>();
  public readonly metadata = new Map<string, CachedModelEntry>();
  public readonly deletedTempPaths: string[] = [];
  public readonly openedTempPaths: string[] = [];
  public openHandleCount = 0;

  public async listEntries(): Promise<readonly CachedModelEntry[]> {
    return Array.from(this.metadata.values());
  }

  public async getFileSize(relativePath: string): Promise<number | null> {
    const file = this.files.get(relativePath);
    return file !== undefined ? file.byteLength : null;
  }

  public async openTempWrite(tempPath: string): Promise<IAsrCacheWriteHandle> {
    // Simulates a single shared OPFS directory namespace: temp paths collide with final paths.
    this.files.set(tempPath, new Uint8Array(0));
    this.openedTempPaths.push(tempPath);
    let closed = false;
    this.openHandleCount += 1;
    const store = this;
    const close = (): void => {
      if (!closed) {
        closed = true;
        store.openHandleCount -= 1;
      }
    };
    return {
      async write(chunk: Uint8Array): Promise<void> {
        const previous = store.files.get(tempPath) ?? new Uint8Array(0);
        const merged = new Uint8Array(previous.byteLength + chunk.byteLength);
        merged.set(previous, 0);
        merged.set(chunk, previous.byteLength);
        store.files.set(tempPath, merged);
      },
      async commit(finalPath: string): Promise<void> {
        close();
        const data = store.files.get(tempPath) ?? new Uint8Array(0);
        store.files.delete(tempPath);
        store.files.set(finalPath, data);
      },
      async abort(): Promise<void> {
        close();
        store.files.delete(tempPath);
        store.deletedTempPaths.push(tempPath);
      },
    };
  }

  public async deleteFile(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }

  public async recordMetadata(entry: CachedModelEntry): Promise<void> {
    this.metadata.set(`${entry.modelId}/${entry.version}/${entry.fileName}`, entry);
  }

  public async deleteMetadata(relativePath: string): Promise<void> {
    this.metadata.delete(relativePath);
  }
}

export function sha256Hex(data: Uint8Array): string {
  const hasher = new StreamingSha256();
  hasher.update(data);
  return hasher.digestHex();
}

export function makeByteStream(data: Uint8Array, chunkSize = 7): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < data.byteLength; i += chunkSize) {
        controller.enqueue(data.subarray(i, Math.min(data.byteLength, i + chunkSize)));
      }
      controller.close();
    },
  });
}

export function makeResponse(data: Uint8Array, responseUrl: string): Response {
  const response = new Response(makeByteStream(data), { status: 200 });
  Object.defineProperty(response, "url", { value: responseUrl });
  return response;
}

export function makeCustomResponse(
  body: ReadableStream<Uint8Array>,
  responseUrl: string,
  status = 200,
): Response {
  const response = new Response(body, { status });
  Object.defineProperty(response, "url", { value: responseUrl });
  return response;
}
