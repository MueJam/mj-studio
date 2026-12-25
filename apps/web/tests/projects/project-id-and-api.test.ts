import { describe, expect, it } from "vitest";
import {
  buildStudioHardHref,
  isValidProjectId,
  normalizeSingleQueryParam,
} from "../../src/modules/projects/project-id";
import {
  createWorkspaceProject,
  getUsageSummary,
  getWorkspaceProject,
  listWorkspaceProjects,
  updateWorkspaceProject,
} from "../../src/modules/projects/projects-api";
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  MAX_TEMPLATE_SNAPSHOT_BYTES,
  useTemplate,
} from "../../src/modules/projects/templates-api";

function mockProjectsRoute(url: string, method: string, body: Record<string, unknown>): Response {
  if (method === "POST" && url.endsWith("/api/projects")) {
    return Response.json(
      { project: { id: "p1", name: body.title, crated_at: "2026-12-25T10:00:00Z" } },
      { status: 201 },
    );
  }
  if (method === "PATCH") {
    return Response.json({
      project: { id: "p1", title: body.title, updatedAt: "2026-12-25T11:00:00Z" },
    });
  }
  if (url.includes("/missing"))
    return Response.json({ error: { code: "not_found" } }, { status: 404 });
  if (url.endsWith("/api/usage")) {
    return Response.json({
      availableCredits: 120,
      reservedCredits: 10,
      freeRunsUsedThisMonth: 2,
      freeRunsLimit: 5,
      planTier: "free",
    });
  }
  return Response.json({ projects: [{ id: "p1", name: "Cairo", crated_at: "2026-12-01" }] });
}

describe("T-065 project id validation, strict Drizzle payloads, and templates API", () => {
  it("validates project ids and rejects reserved 'new' and malformed segments", () => {
    expect(isValidProjectId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidProjectId("project-abc_123")).toBe(true);
    for (const bad of ["", "new", "NEW", "../etc", "a/b", "has space", "a".repeat(129)]) {
      expect(isValidProjectId(bad), bad).toBe(false);
    }
    expect(buildStudioHardHref("ar", "proj 1")).toBe("/ar/studio/proj%201");
    expect(normalizeSingleQueryParam("true")).toBe("true");
    expect(normalizeSingleQueryParam(["true", "false"])).toBe("true");
    expect(normalizeSingleQueryParam(undefined)).toBeUndefined();
  });

  it("sends strict Drizzle POST/PATCH payloads and still parses legacy hasura-prod rows", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url: String(url), body });
      return mockProjectsRoute(String(url), init?.method ?? "GET", body);
    }) as typeof fetch;

    const created = await createWorkspaceProject(
      {
        title: "Cairo Launch",
        width: 1080,
        height: 1920,
        fpsNum: 30,
        fpsDen: 1,
        colorSpace: "rec709",
        audioSampleRate: 48000,
      },
      fetchImpl,
    );
    expect(created.kind).toBe("ok");
    expect(calls[0]?.body).toEqual({
      title: "Cairo Launch",
      width: 1080,
      height: 1920,
      fpsNum: 30,
      fpsDen: 1,
      colorSpace: "rec709",
      audioSampleRate: 48000,
    });
    expect("name" in (calls[0]?.body ?? {})).toBe(false);
    expect("description" in (calls[0]?.body ?? {})).toBe(false);

    const updated = await updateWorkspaceProject(
      "p1",
      { title: "Renamed", width: 1920 },
      fetchImpl,
    );
    expect(updated.kind).toBe("ok");
    expect(calls[1]?.body).toEqual({ title: "Renamed", width: 1920 });
    expect("name" in (calls[1]?.body ?? {})).toBe(false);

    expect((await listWorkspaceProjects(fetchImpl)).kind).toBe("ok");
    expect((await getWorkspaceProject("missing", fetchImpl)).kind).toBe("not_found");
    const usage = await getUsageSummary(fetchImpl);
    expect(usage.kind).toBe("ok");
    if (usage.kind === "ok") expect(usage.summary.availableCredits).toBe(120);
  });

  it("handles templates CRUD, 64 KiB cap, and unmounted 404/503 unavailable states", async () => {
    const unmounted = (async () => Response.json({}, { status: 404 })) as typeof fetch;
    expect((await listTemplates({ scope: "mine" }, unmounted)).kind).toBe("unavailable");
    expect((await useTemplate("550e8400-e29b-41d4-a716-446655440000", unmounted)).kind).toBe(
      "unavailable",
    );

    const oversized = await createTemplate(
      {
        name: "Big",
        description: "",
        category: "video",
        isPublic: false,
        durationFlicks: 705_600_000,
        widthPx: 1920,
        heightPx: 1080,
        fpsNum: 30,
        fpsDen: 1,
        snapshotJson: { blob: "a".repeat(MAX_TEMPLATE_SNAPSHOT_BYTES + 10) },
      },
      unmounted,
    );
    expect(oversized.kind).toBe("payload_too_large");

    const okFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/duplicate")) {
        return Response.json(
          {
            template: {
              id: "t2",
              ownerId: "u1",
              name: "Copy",
              description: "",
              category: "video",
              isPublic: false,
              useCount: 0,
              durationFlicks: 705_600_000,
              widthPx: 1920,
              heightPx: 1080,
              fpsNum: 30,
              fpsDen: 1,
              snapshotJson: {},
              createdAt: "2026-12-25",
              updatedAt: "2026-12-25",
            },
          },
          { status: 201 },
        );
      }
      if (init?.method === "DELETE") return Response.json({ deleted: true, id: "t1" });
      return Response.json(
        {
          template: {
            id: "t1",
            ownerId: "u1",
            name: "Reel",
            description: "",
            category: "shorts",
            isPublic: false,
            useCount: 1,
            durationFlicks: 705_600_000,
            widthPx: 1080,
            heightPx: 1920,
            fpsNum: 30,
            fpsDen: 1,
            snapshotJson: {},
            createdAt: "2026-12-25",
            updatedAt: "2026-12-25",
          },
          projectPayload: {
            sourceTemplateId: "t1",
            title: "Reel",
            durationFlicks: 705_600_000,
            widthPx: 1080,
            heightPx: 1920,
            fpsNum: 30,
            fpsDen: 1,
            snapshotJson: {},
          },
        },
        { status: 200 },
      );
    }) as typeof fetch;

    expect((await duplicateTemplate("t1", "Copy", okFetch)).kind).toBe("ok");
    expect((await useTemplate("t1", okFetch)).kind).toBe("ok");
    expect((await deleteTemplate("t1", okFetch)).kind).toBe("ok");
  });
});
