import { describe, expect, it, vi } from "vitest";
import {
  createWorkspaceProject,
  deleteWorkspaceProject,
  listWorkspaceProjects,
  updateWorkspaceProject,
} from "../../src/modules/projects/projects-api";
import { formatProjectDate, getProjectsCopy } from "../../src/modules/projects/projects-copy";

function handlePostProject(init?: RequestInit): Response {
  const body = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
  if (body.title === "TooMany") {
    return Response.json({ error: { code: "PROJECT_LIMIT_REACHED" } }, { status: 403 });
  }
  return Response.json(
    {
      project: {
        id: "proj-2",
        name: body.title,
        description: "",
        crated_at: "2026-12-02T10:00:00Z",
      },
    },
    { status: 201 },
  );
}

const STATIC_ROUTES: Readonly<Record<string, () => Response>> = {
  "GET /api/projects": () =>
    Response.json({
      projects: [
        {
          id: "proj-1",
          name: "Cairo Episode 1",
          description: "Pilot edit",
          crated_at: "2026-12-01T10:00:00Z",
        },
      ],
    }),
  "PATCH /api/projects/proj-1": () =>
    Response.json({
      project: {
        id: "proj-1",
        name: "Renamed",
        description: "Updated",
        crated_at: "2026-12-01T10:00:00Z",
      },
    }),
  "DELETE /api/projects/proj-1": () => Response.json({ deleted: true, id: "proj-1" }),
};

function mockProjectsRoute(url: string, method: string, init?: RequestInit): Response {
  const key = `${method} ${url}`;
  if (key === "POST /api/projects") return handlePostProject(init);
  return STATIC_ROUTES[key]?.() ?? Response.json({}, { status: 404 });
}

describe("projects workspace api & bilingual copy", () => {
  it("maps legacy Hasura-prod crated_at/name rows and handles CRUD + PROJECT_LIMIT_REACHED", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      mockProjectsRoute(String(input), init?.method ?? "GET", init),
    );

    const list = await listWorkspaceProjects(fetchMock as typeof fetch);
    expect(list.kind).toBe("ok");
    if (list.kind === "ok") {
      expect(list.projects[0]?.title).toBe("Cairo Episode 1");
      expect(list.projects[0]?.updatedAt).toBe("2026-12-01T10:00:00Z");
    }
    const limited = await createWorkspaceProject(
      { title: "TooMany", description: "" },
      fetchMock as typeof fetch,
    );
    expect(limited.kind).toBe("limit_reached");
    const created = await createWorkspaceProject(
      { title: "New Reel", description: "" },
      fetchMock as typeof fetch,
    );
    expect(created.kind).toBe("ok");
    const renamed = await updateWorkspaceProject(
      "proj-1",
      { title: "Renamed", description: "Updated" },
      fetchMock as typeof fetch,
    );
    expect(renamed.kind).toBe("ok");
    if (renamed.kind === "ok") expect(renamed.project.title).toBe("Renamed");
    const deleted = await deleteWorkspaceProject("proj-1", fetchMock as typeof fetch);
    expect(deleted.kind).toBe("ok");
  });

  it("provides complete EN/AR copy and Latin-digit Arabic date formatting", () => {
    expect(getProjectsCopy("en").heading).toBe("Projects");
    expect(getProjectsCopy("ar").heading).toBe("المشاريع");
    expect(getProjectsCopy("en").upgradeAction.length).toBeGreaterThan(0);
    expect(getProjectsCopy("ar").upgradeAction.length).toBeGreaterThan(0);
    expect(formatProjectDate("2026-12-01T10:00:00Z", "ar")).toMatch(/\d{4}/);
    expect(formatProjectDate("2026-12-01T10:00:00Z", "en")).toMatch(/2026/);
  });
});
