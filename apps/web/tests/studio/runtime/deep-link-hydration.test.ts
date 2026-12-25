import { describe, expect, it, vi } from "vitest";
import { fetchCloudProject } from "../../../src/modules/studio/runtime-bridge/cloud-project-adapter";
import { hydrateStudioProject } from "../../../src/modules/studio/runtime-bridge/hydrate-project";
import {
  classifyProjectId,
  isValidStudioRouteId,
} from "../../../src/modules/studio/runtime-bridge/project-id";
import { createEmptyProject } from "../../../src/studio-runtime/projects/project-model";

const CLOUD_UUID = "550e8400-e29b-41d4-a716-446655440000";

describe("T-069 deep-link ID classification and hydration", () => {
  it("accepts only UUIDs and local- / local_ prefixed IDs (Option A)", () => {
    expect(classifyProjectId(CLOUD_UUID)).toBe("cloud");
    expect(classifyProjectId("local-launch-reel")).toBe("local");
    expect(classifyProjectId("local_demo_01")).toBe("local");
    expect(classifyProjectId("does-not-exist")).toBe("invalid");
    expect(classifyProjectId("../evil")).toBe("invalid");
    expect(isValidStudioRouteId("does-not-exist")).toBe(false);
    expect(isValidStudioRouteId(CLOUD_UUID)).toBe(true);
    expect(isValidStudioRouteId("local-demo")).toBe(true);
  });

  it("never calls /api/projects/* for local-* IDs on OPFS miss", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => Response.json({}));
    const result = await hydrateStudioProject("local-missing-demo", {
      loadFromOpfs: async () => null,
      fetchImpl: fetchSpy,
    });
    expect(result).toEqual({ kind: "not_found", scope: "local" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns OPFS doc directly when present for both local and cloud IDs", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => Response.json({}));
    const opfsDoc = createEmptyProject(CLOUD_UUID, "Cached locally", 1_700_000_000_000);
    const result = await hydrateStudioProject(CLOUD_UUID, {
      loadFromOpfs: async () => opfsDoc,
      fetchImpl: fetchSpy,
    });
    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.source).toBe("opfs");
      expect(result.doc.title).toBe("Cached locally");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("adapts Hasura-prod crated_at and string/object blocksJson cleanly", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        project: {
          id: CLOUD_UUID,
          name: "Hasura Reel",
          crated_at: "2026-12-01T10:00:00.000Z",
          blocksJson: JSON.stringify({ version: 2 }),
        },
      }),
    );
    const res = await fetchCloudProject(CLOUD_UUID, { fetchImpl });
    expect(res.kind).toBe("ok");
    if (res.kind === "ok") {
      expect(res.doc.title).toBe("Hasura Reel");
      expect(res.doc.id).toBe(CLOUD_UUID);
    }

    const corruptRes = await fetchCloudProject(CLOUD_UUID, {
      fetchImpl: async () =>
        Response.json({
          project: { id: CLOUD_UUID, name: "Broken", blocksJson: "{not-valid-json" },
        }),
    });
    expect(corruptRes.kind).toBe("corrupt");
  });

  it("maps 401, 403, 404, 503, and network errors to explicit typed states", async () => {
    for (const [status, expected] of [
      [401, "unauthenticated"],
      [403, "forbidden"],
      [404, "not_found"],
      [503, "offline"],
    ] as const) {
      const res = await hydrateStudioProject(CLOUD_UUID, {
        loadFromOpfs: async () => null,
        fetchImpl: async () => new Response("err", { status }),
      });
      expect(res.kind).toBe(expected);
    }
    const netErr = await hydrateStudioProject(CLOUD_UUID, {
      loadFromOpfs: async () => null,
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });
    expect(netErr.kind).toBe("offline");
  });
});
