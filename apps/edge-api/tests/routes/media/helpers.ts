import type { MuejamDatabase } from "@muejam/db";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../../src/auth/config";
import { sha256Hex } from "../../../src/auth/crypto";
import { createEdgeSecurityApp } from "../../../src/middleware/security-pipeline";
import {
  createDrizzleMediaRepository,
  createWasabiStorageAdapter,
  hexSha256ToBase64,
  type IObjectStorageAdapter,
  registerMediaRoutes,
  type StorageHeadResult,
  type StorageObjectResult,
} from "../../../src/routes/media";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../../security/helpers";

export interface StoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly checksumSha256Base64: string | null;
  readonly etag: string;
}

export class InMemoryWasabiAdapter implements IObjectStorageAdapter {
  readonly objects = new Map<string, StoredObject>();
  readonly putCalls: string[] = [];
  readonly deleteCalls: string[] = [];
  readonly headCalls: string[] = [];
  private readonly delegate = createWasabiStorageAdapter({
    bucket: "muejam-media-test",
    accessKeyId: "test-wasabi-access-key-id",
    secretAccessKey: "test-wasabi-secret-access-key-placeholder",
    region: "eu-south-1",
  });

  presignPut: IObjectStorageAdapter["presignPut"] = (p) => this.delegate.presignPut(p);
  presignGet: IObjectStorageAdapter["presignGet"] = (p) => this.delegate.presignGet(p);

  async headObject(key: string): Promise<StorageHeadResult | null> {
    this.headCalls.push(key);
    const obj = this.objects.get(key);
    if (obj === undefined) return null;
    return {
      contentLength: obj.bytes.byteLength,
      contentType: obj.contentType,
      checksumSha256Base64: obj.checksumSha256Base64,
      etag: obj.etag,
    };
  }

  async putObject(params: Parameters<IObjectStorageAdapter["putObject"]>[0]): Promise<void> {
    this.putCalls.push(params.key);
    const sha = await sha256Hex(params.bytes);
    this.objects.set(params.key, {
      bytes: params.bytes.slice(),
      contentType: params.contentType,
      checksumSha256Base64: hexSha256ToBase64(sha),
      etag: `"${sha.slice(0, 32)}"`,
    });
  }

  async getObject(key: string, maxBytes: number): Promise<StorageObjectResult | null> {
    const obj = this.objects.get(key);
    if (obj === undefined) return null;
    if (obj.bytes.byteLength > maxBytes) throw new Error("Object exceeds maxBytes.");
    return {
      body: obj.bytes.slice(),
      contentType: obj.contentType,
      contentLength: obj.bytes.byteLength,
    };
  }

  async deleteObject(key: string): Promise<void> {
    this.deleteCalls.push(key);
    this.objects.delete(key);
  }
}

export interface MediaTestContext {
  readonly dbCtx: LedgerTestDb;
  readonly storage: InMemoryWasabiAdapter;
  readonly app: ReturnType<typeof createEdgeSecurityApp>;
  readonly userA: { readonly userId: string; readonly projectId: string; readonly cookie: string };
  readonly userB: { readonly userId: string; readonly projectId: string; readonly cookie: string };
}

export async function createMediaTestContext(): Promise<MediaTestContext> {
  const dbCtx = await createLedgerTestDb();
  const clock = createTestClock(Date.UTC(2026, 11, 23, 12, 0, 0));
  const securityConfig = loadEdgeSecurityConfig(createTestEnv());
  const seededA = await seedUserProject(dbCtx, "alice-media@muejam.test");
  const seededB = await seedUserProject(dbCtx, "bob-media@muejam.test");
  const cookieA = await createAccessCookieHeader(securityConfig, {
    sub: seededA.userId,
    nowMs: clock.now(),
  });
  const cookieB = await createAccessCookieHeader(securityConfig, {
    sub: seededB.userId,
    nowMs: clock.now(),
  });
  const storage = new InMemoryWasabiAdapter();
  const repo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
  const app = createEdgeSecurityApp({ config: securityConfig, nowFn: clock.now });
  registerMediaRoutes(app, { repo, storage, nowFn: clock.now });
  return {
    dbCtx,
    storage,
    app,
    userA: { userId: seededA.userId, projectId: seededA.projectId, cookie: cookieA },
    userB: { userId: seededB.userId, projectId: seededB.projectId, cookie: cookieB },
  };
}

export function authedJsonRequest(
  path: string,
  method: "GET" | "POST" | "DELETE",
  cookie: string,
  body?: unknown,
  origin: string = TEST_APP_ORIGIN,
): Request {
  const headers: Record<string, string> = { cookie, origin };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
