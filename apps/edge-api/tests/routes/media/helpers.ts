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
  createS3R2Adapter,
  hexSha256ToBase64,
  type IR2StorageAdapter,
  type R2HeadResult,
  type R2ObjectResult,
  registerMediaRoutes,
} from "../../../src/routes/media";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../../security/helpers";

export interface StoredR2Object {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly checksumSha256Base64: string | null;
  readonly etag: string;
}

export class InMemoryR2Adapter implements IR2StorageAdapter {
  readonly objects = new Map<string, StoredR2Object>();
  readonly putCalls: string[] = [];
  readonly deleteCalls: string[] = [];
  readonly headCalls: string[] = [];
  private readonly delegate = createS3R2Adapter({
    accountId: "testacct123",
    bucket: "muejam-media-test",
    accessKeyId: "test-r2-access-key-id",
    secretAccessKey: "test-r2-secret-access-key-placeholder",
  });

  presignPut: IR2StorageAdapter["presignPut"] = (p) => this.delegate.presignPut(p);
  presignGet: IR2StorageAdapter["presignGet"] = (p) => this.delegate.presignGet(p);

  async headObject(key: string): Promise<R2HeadResult | null> {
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

  async putObject(params: Parameters<IR2StorageAdapter["putObject"]>[0]): Promise<void> {
    this.putCalls.push(params.key);
    const sha = await sha256Hex(params.bytes);
    this.objects.set(params.key, {
      bytes: params.bytes.slice(),
      contentType: params.contentType,
      checksumSha256Base64: hexSha256ToBase64(sha),
      etag: `"${sha.slice(0, 32)}"`,
    });
  }

  async getObject(key: string, maxBytes: number): Promise<R2ObjectResult | null> {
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
  readonly r2: InMemoryR2Adapter;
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
  const r2 = new InMemoryR2Adapter();
  const repo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
  const app = createEdgeSecurityApp({ config: securityConfig, nowFn: clock.now });
  registerMediaRoutes(app, { repo, r2, nowFn: clock.now });
  return {
    dbCtx,
    r2,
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
