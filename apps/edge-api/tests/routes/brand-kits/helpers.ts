import type { MuejamDatabase } from "@muejam/db";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../../src/auth/config";
import { createEdgeSecurityApp } from "../../../src/middleware/security-pipeline";
import {
  computeIeeeCrc32,
  createDrizzleBrandKitRepository,
  registerBrandKitRoutes,
} from "../../../src/routes/brand-kits";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../../security/helpers";
import { InMemoryWasabiAdapter } from "../media/helpers";

export function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.byteLength, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.byteLength, computeIeeeCrc32(out, 4, 8 + data.byteLength), false);
  return out;
}

export function buildValidPng(
  width = 1,
  height = 1,
  extraIdat: Uint8Array = new Uint8Array([0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1]),
): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  const ihdr = makePngChunk("IHDR", ihdrData);
  const idat = makePngChunk("IDAT", extraIdat);
  const iend = makePngChunk("IEND", new Uint8Array(0));
  const out = new Uint8Array(sig.length + ihdr.length + idat.length + iend.length);
  let off = 0;
  for (const part of [sig, ihdr, idat, iend]) {
    out.set(part, off);
    off += part.length;
  }
  return out;
}

function wrapWebp(chunkType: string, payload: Uint8Array): Uint8Array {
  const pad = payload.length & 1;
  const riffSize = 4 + 8 + payload.length + pad;
  const out = new Uint8Array(8 + riffSize);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = "RIFF".charCodeAt(i);
  view.setUint32(4, riffSize, true);
  for (let i = 0; i < 4; i++) out[8 + i] = "WEBP".charCodeAt(i);
  for (let i = 0; i < 4; i++) out[12 + i] = chunkType.charCodeAt(i);
  view.setUint32(16, payload.length, true);
  out.set(payload, 20);
  return out;
}

export function buildValidVp8Webp(width = 16, height = 16): Uint8Array {
  const payload = new Uint8Array(10);
  payload[0] = 0x00; // keyframe bit 0
  payload[3] = 0x9d;
  payload[4] = 0x01;
  payload[5] = 0x2a;
  const view = new DataView(payload.buffer);
  view.setUint16(6, width & 0x3fff, true);
  view.setUint16(8, height & 0x3fff, true);
  return wrapWebp("VP8 ", payload);
}

export function buildValidVp8lWebp(width = 16, height = 16): Uint8Array {
  const payload = new Uint8Array(5);
  payload[0] = 0x2f;
  const view = new DataView(payload.buffer);
  const packed = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  view.setUint32(1, packed >>> 0, true);
  return wrapWebp("VP8L", payload);
}

export function buildValidVp8xWebp(width = 32, height = 24): Uint8Array {
  const payload = new Uint8Array(10);
  const w = width - 1;
  const h = height - 1;
  payload[4] = w & 0xff;
  payload[5] = (w >> 8) & 0xff;
  payload[6] = (w >> 16) & 0xff;
  payload[7] = h & 0xff;
  payload[8] = (h >> 8) & 0xff;
  payload[9] = (h >> 16) & 0xff;
  return wrapWebp("VP8X", payload);
}

export interface BrandKitTestContext {
  readonly dbCtx: LedgerTestDb;
  readonly storage: InMemoryWasabiAdapter;
  readonly app: ReturnType<typeof createEdgeSecurityApp>;
  readonly userA: { readonly userId: string; readonly cookie: string };
  readonly userB: { readonly userId: string; readonly cookie: string };
}

export async function createBrandKitTestContext(): Promise<BrandKitTestContext> {
  const dbCtx = await createLedgerTestDb();
  const clock = createTestClock(Date.UTC(2026, 11, 23, 12, 0, 0));
  const securityConfig = loadEdgeSecurityConfig(createTestEnv());
  const seededA = await seedUserProject(dbCtx, "alice-kits@muejam.test");
  const seededB = await seedUserProject(dbCtx, "bob-kits@muejam.test");
  const cookieA = await createAccessCookieHeader(securityConfig, {
    sub: seededA.userId,
    nowMs: clock.now(),
  });
  const cookieB = await createAccessCookieHeader(securityConfig, {
    sub: seededB.userId,
    nowMs: clock.now(),
  });
  const storage = new InMemoryWasabiAdapter();
  const repo = createDrizzleBrandKitRepository(dbCtx.db as unknown as MuejamDatabase);
  const app = createEdgeSecurityApp({ config: securityConfig, nowFn: clock.now });
  registerBrandKitRoutes(app, { repo, storage });
  return {
    dbCtx,
    storage,
    app,
    userA: { userId: seededA.userId, cookie: cookieA },
    userB: { userId: seededB.userId, cookie: cookieB },
  };
}

export function kitRequest(
  path: string,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  cookie: string,
  contentType?: string,
  body?: BodyInit | Uint8Array,
): Request {
  const headers: Record<string, string> = { cookie, origin: TEST_APP_ORIGIN };
  if (contentType !== undefined) headers["content-type"] = contentType;
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: body as unknown as BodyInit } : {}),
  });
}
