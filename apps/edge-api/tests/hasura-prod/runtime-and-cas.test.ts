import { describe, expect, it, vi } from "vitest";
import {
  extractLegacyStudioObjectKey,
  parseLegacyStudioObjectKey,
  signHasuraJwt,
} from "../../src/hasura-prod";
import type { IObjectStorageAdapter } from "../../src/routes/media/wasabi-adapter";
import { createEdgeRuntime, resolveBackendMode } from "../../src/runtime";

const TEST_SECRET = "test-hasura-hs256-secret-key-at-least-32-chars";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_PROJECT_ID = "44444444-4444-4444-8444-444444444444";

const PROD_ENV = {
  MUEJAM_BACKEND_MODE: "hasura-prod",
  HASURA_GRAPHQL_URL: "https://graphql.muejam.com/v1/graphql",
  HASURA_ADMIN_SECRET: "admin-secret-never-exposed",
  HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: "HS256", key: TEST_SECRET }),
  APP_ORIGIN: "https://studio.muejam.com",
};

function makeFakeStorage(bytes: Uint8Array): IObjectStorageAdapter {
  return {
    presignPut: vi.fn(),
    presignGet: vi.fn(),
    headObject: vi.fn(),
    putObject: vi.fn(),
    deleteObject: vi.fn(),
    getObject: vi.fn(async (key: string) =>
      key === `studio-uploads/${PROJECT_ID}/clip.mp4`
        ? { body: bytes, contentType: "video/mp4", contentLength: bytes.byteLength }
        : null,
    ),
  };
}

describe("runtime.ts hasura-prod mounting, CAS blocks_json & key-safe Wasabi proxy", () => {
  it("defaults to drizzle mode unless MUEJAM_BACKEND_MODE=hasura-prod", () => {
    expect(resolveBackendMode({})).toBe("drizzle");
    expect(resolveBackendMode({ MUEJAM_BACKEND_MODE: "drizzle" })).toBe("drizzle");
    expect(resolveBackendMode({ MUEJAM_BACKEND_MODE: "HASURA-PROD" })).toBe("hasura-prod");
  });

  it("mounts hasura-prod via createEdgeRuntime and supports CAS blocks_json save + 409 conflict", async () => {
    const token = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: USER_ID,
      allowedRoles: ["user"],
      defaultRole: "user",
      expiresInSec: 3600,
    });
    let serverRev = 2;
    let serverBlocks: Record<string, unknown> = { version: 2, revision: 2, items: [] };

    const handleCasQuery = (query: string, variables?: Record<string, unknown>): Response => {
      if (query.includes("UpdateProjectBlocksCas")) {
        if (variables?.expectedRevision === serverRev) {
          serverBlocks = variables.blocksJson as Record<string, unknown>;
          serverRev = Number(serverBlocks.revision);
          return Response.json({
            data: {
              update_Voice_Studio_projects: {
                affected_rows: 1,
                returning: [
                  {
                    id: PROJECT_ID,
                    name: "My Edit",
                    description: "",
                    crated_at: "2026-12-01T10:00:00Z",
                    blocks_json: serverBlocks,
                  },
                ],
              },
            },
          });
        }
        return Response.json({
          data: { update_Voice_Studio_projects: { affected_rows: 0, returning: [] } },
        });
      }
      if (query.includes("GetStudioProject")) {
        return Response.json({
          data: {
            Voice_Studio_projects: [
              {
                id: PROJECT_ID,
                name: "My Edit",
                description: "",
                crated_at: "2026-12-01T10:00:00Z",
                blocks_json: serverBlocks,
              },
            ],
          },
        });
      }
      return Response.json({ data: {} });
    };

    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables?: Record<string, unknown>;
      };
      return handleCasQuery(body.query, body.variables);
    };

    const rt = createEdgeRuntime(PROD_ENV, {
      hasuraFetchImpl: fetchImpl,
      hasuraStorage: makeFakeStorage(new Uint8Array([0, 1, 2, 3, 4, 5])),
    });
    expect(rt.mode).toBe("hasura-prod");

    // Matching revision succeeds and advances revision 2 -> 3
    const okRes = await rt.app.request(`/api/projects/${PROJECT_ID}/blocks`, {
      method: "PATCH",
      headers: {
        cookie: `token=${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        expectedRevision: 2,
        blocksJson: { version: 2, items: [{ id: "c1" }] },
      }),
    });
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { revision: number; ok: boolean };
    expect(okJson.ok).toBe(true);
    expect(okJson.revision).toBe(3);

    // Stale revision fails with 409 TIMELINE_REVISION_CONFLICT + latest server snapshot
    const staleRes = await rt.app.request("/api/project/save-timeline", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        projectId: PROJECT_ID,
        expectedRevision: 2,
        blocksJson: { version: 2, items: [{ id: "stale" }] },
      }),
    });
    expect(staleRes.status).toBe(409);
    const staleJson = (await staleRes.json()) as {
      error: { code: string };
      serverRevision: number;
    };
    expect(staleJson.error.code).toBe("TIMELINE_REVISION_CONFLICT");
    expect(staleJson.serverRevision).toBe(3);
  });

  it("validates canonical legacy keys and rejects arbitrary ?url= SSRF", async () => {
    expect(parseLegacyStudioObjectKey(`studio-uploads/${PROJECT_ID}/clip.mp4`)).toEqual({
      key: `studio-uploads/${PROJECT_ID}/clip.mp4`,
      projectId: PROJECT_ID,
      fileName: "clip.mp4",
    });
    expect(parseLegacyStudioObjectKey(`studio-uploads/${PROJECT_ID}/../secret.mp4`)).toBeNull();
    expect(parseLegacyStudioObjectKey("https://evil.example/a.mp4")).toBeNull();

    const extracted = extractLegacyStudioObjectKey(
      `https://s3.eu-south-1.wasabisys.com/my-bucket/studio-uploads/${PROJECT_ID}/clip.mp4`,
      { endpoint: "https://s3.eu-south-1.wasabisys.com", bucket: "my-bucket" },
    );
    expect(extracted?.key).toBe(`studio-uploads/${PROJECT_ID}/clip.mp4`);
    expect(
      extractLegacyStudioObjectKey(
        `https://evil.example/my-bucket/studio-uploads/${PROJECT_ID}/clip.mp4`,
        { endpoint: "https://s3.eu-south-1.wasabisys.com", bucket: "my-bucket" },
      ),
    ).toBeNull();

    const token = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: USER_ID,
      allowedRoles: ["user"],
      defaultRole: "user",
      expiresInSec: 3600,
    });
    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        variables?: { id?: string };
      };
      return Response.json({
        data: {
          Voice_Studio_projects: body.variables?.id === PROJECT_ID ? [{ id: PROJECT_ID }] : [],
        },
      });
    };
    const rt = createEdgeRuntime(PROD_ENV, {
      hasuraFetchImpl: fetchImpl,
      hasuraStorage: makeFakeStorage(new Uint8Array([10, 20, 30, 40, 50, 60])),
    });

    const ssrf = await rt.app.request(
      "/api/asset-proxy/legacy-key?url=https://evil.example/video.mp4",
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(ssrf.status).toBe(403);

    const other = await rt.app.request(
      `/api/asset-proxy/legacy-key?key=studio-uploads/${OTHER_PROJECT_ID}/clip.mp4`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(other.status).toBe(404);

    const range = await rt.app.request(
      `/api/asset-proxy/legacy-key?key=studio-uploads/${PROJECT_ID}/clip.mp4`,
      { headers: { authorization: `Bearer ${token}`, range: "bytes=1-3" } },
    );
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe("bytes 1-3/6");
    expect(Array.from(new Uint8Array(await range.arrayBuffer()))).toEqual([20, 30, 40]);
  });
});
