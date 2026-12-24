import type { ILedgerSqlExecutor } from "@muejam/db";
import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  type IStockSearchPort,
  type IToolJobRunner,
  type IToolsFolderRepository,
  type IToolsGenerationRepository,
  type IToolsJobRepository,
  registerToolsRoutes,
  type ToolFolderRecord,
  type ToolGenerationRecord,
  type ToolJobRecord,
  type ToolLedgerEntry,
  type ToolProjectSummary,
} from "../../src/routes/tools";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";
const PROJECT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function makeInMemoryHarness(opts?: {
  balance?: number;
  failRunner?: boolean;
  failJobCreate?: boolean;
}) {
  const folders = new Map<string, ToolFolderRecord>();
  const projects = new Map<string, ToolProjectSummary>([
    [
      PROJECT_A,
      { id: PROJECT_A, ownerId: OWNER_A, title: "Launch Reel", folderId: null, updatedAtMs: 1 },
    ],
  ]);
  const generations = new Map<string, ToolGenerationRecord>();
  const jobs = new Map<string, ToolJobRecord>();
  const ledgerEvents: string[] = [];
  let balance = opts?.balance ?? 20;
  const held = new Map<string, number>();

  const foldersRepo: IToolsFolderRepository = {
    listFolders: async (ownerId) => [...folders.values()].filter((f) => f.ownerId === ownerId),
    createFolder: async (input) => {
      folders.set(input.id, input);
      return input;
    },
    findFolderById: async (id) => folders.get(id) ?? null,
    listProjects: async (ownerId, { folderId }) =>
      [...projects.values()].filter(
        (p) => p.ownerId === ownerId && (folderId === undefined || p.folderId === folderId),
      ),
    findProjectById: async (id) => projects.get(id) ?? null,
    assignProjectFolder: async (projectId, ownerId, folderId, updatedAtMs) => {
      const ex = projects.get(projectId);
      if (!ex || ex.ownerId !== ownerId) return null;
      const next = { ...ex, folderId, updatedAtMs };
      projects.set(projectId, next);
      return next;
    },
    listProjectItems: async (projectId, ownerId) =>
      [...jobs.values()]
        .filter((j) => j.ownerId === ownerId && j.attachedProjectId === projectId)
        .map((j) => ({
          id: j.id,
          projectId,
          ownerId,
          kind: j.kind,
          title: j.kind,
          sourceId: j.id,
          createdAtMs: j.createdAtMs,
        })),
  };

  const generationsRepo: IToolsGenerationRepository = {
    listForOwner: async (ownerId) => [...generations.values()].filter((g) => g.ownerId === ownerId),
    findById: async (id) => generations.get(id) ?? null,
    create: async (rec) => {
      generations.set(rec.id, rec);
      return rec;
    },
    updateForOwner: async (id, ownerId, patch) => {
      const ex = generations.get(id);
      if (!ex || ex.ownerId !== ownerId) return null;
      const next = { ...ex, ...patch };
      generations.set(id, next);
      return next;
    },
    deleteForOwner: async (id, ownerId) => {
      const ex = generations.get(id);
      if (!ex || ex.ownerId !== ownerId) return false;
      return generations.delete(id);
    },
  };

  const ledgerEntries: ToolLedgerEntry[] = [];
  const jobsRepo: IToolsJobRepository = {
    listForOwner: async (ownerId) => [...jobs.values()].filter((j) => j.ownerId === ownerId),
    findById: async (id) => jobs.get(id) ?? null,
    create: async (rec) => {
      if (opts?.failJobCreate) throw new Error("db create failed");
      jobs.set(rec.id, rec);
      return rec;
    },
    updateForOwner: async (id, ownerId, patch) => {
      const ex = jobs.get(id);
      if (!ex || ex.ownerId !== ownerId) return null;
      const next = { ...ex, ...patch };
      jobs.set(id, next);
      return next;
    },
    listLedgerForOwner: async (ownerId) => ledgerEntries.filter((e) => e.ownerId === ownerId),
  };

  const ledgerRow = (ok: boolean, reason: string | null, id: string | null, res: number) =>
    [
      {
        ok,
        reason,
        ledger_id: id,
        available_after: String(balance),
        reserved_after: String(res),
        idempotent_replay: false,
      },
    ] as never;
  const ledgerExecutor: ILedgerSqlExecutor = {
    query: async (q) => {
      const raw = q as unknown as { queryChunks?: unknown[] };
      const text = JSON.stringify(raw.queryChunks ?? raw);
      if (text.includes("reserve_credits")) {
        ledgerEvents.push("reserve");
        if (balance < 5) return ledgerRow(false, "insufficient_credits", null, 0);
        balance -= 5;
        held.set("last", 5);
        return ledgerRow(true, null, "led-1", 5);
      }
      if (text.includes('"release"')) {
        ledgerEvents.push("release");
        balance += held.get("last") ?? 0;
        held.delete("last");
        return ledgerRow(true, null, "led-rel", 0);
      }
      ledgerEvents.push("settle");
      held.delete("last");
      return ledgerRow(true, null, "led-set", 0);
    },
  };

  const runner: IToolJobRunner = {
    estimateCredits: (kind) => (kind === "image_gen" ? 5 : 2),
    run: async (kind) => {
      if (opts?.failRunner) throw new Error("provider boom");
      return { outputJson: { kind, result: "ok" }, actualCredits: kind === "image_gen" ? 5 : 2 };
    },
  };

  const stock: IStockSearchPort = {
    search: async () => [
      {
        id: "px-1",
        provider: "pixabay",
        kind: "image",
        previewUrl: "https://cdn.pixabay.com/p/1.jpg",
        mediaUrl: "https://cdn.pixabay.com/m/1.jpg",
        tags: ["desert"],
        author: "artist",
      },
      {
        id: "px-evil",
        provider: "pixabay",
        kind: "image",
        previewUrl: "https://evil.example/p.jpg",
        mediaUrl: "http://127.0.0.1/m.jpg",
        tags: ["bad"],
        author: "evil",
      },
    ],
  };

  const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
  registerToolsRoutes(app, {
    foldersRepo,
    generationsRepo,
    jobsRepo,
    ledgerExecutor,
    runner,
    stock,
    nowFn: clock.now,
  });

  return { app, secCfg, clock, ledgerEvents, getBalance: () => balance };
}

function req(method: string, path: string, cookie?: string, body?: unknown): Request {
  const headers: Record<string, string> = { origin: TEST_APP_ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("/api/tools/* routes (T-047)", () => {
  it("enforces default-deny auth (401) across tools endpoints", async () => {
    const { app } = makeInMemoryHarness();
    for (const [method, path] of [
      ["GET", "/api/tools/folders"],
      ["GET", "/api/tools/projects"],
      ["GET", "/api/tools/generations"],
      ["GET", "/api/tools/jobs"],
      ["GET", "/api/tools/ledger"],
      ["GET", "/api/tools/stock-search?q=sky"],
    ] as const) {
      const res = await app.fetch(req(method, path));
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("supports folders, projects assignment, items listing, and blocks cross-tenant access", async () => {
    const { app, secCfg, clock } = makeInMemoryHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: OWNER_B, nowMs: clock.now() });

    const created = await app.fetch(req("POST", "/api/tools/folders", cookieA, { name: "Ads" }));
    expect(created.status).toBe(201);
    const { folder } = (await created.json()) as { folder: { id: string } };

    const listA = await app.fetch(req("GET", "/api/tools/folders", cookieA));
    expect(((await listA.json()) as { folders: unknown[] }).folders).toHaveLength(1);

    const assign = await app.fetch(
      req("PATCH", `/api/tools/projects/${PROJECT_A}/folder`, cookieA, { folderId: folder.id }),
    );
    expect(assign.status).toBe(200);

    const cross = await app.fetch(
      req("PATCH", `/api/tools/projects/${PROJECT_A}/folder`, cookieB, { folderId: null }),
    );
    expect(cross.status).toBe(403);

    const projects = await app.fetch(
      req("GET", `/api/tools/projects?folderId=${folder.id}`, cookieA),
    );
    expect(((await projects.json()) as { projects: unknown[] }).projects).toHaveLength(1);

    const items = await app.fetch(req("GET", `/api/tools/projects/${PROJECT_A}/items`, cookieA));
    expect(items.status).toBe(200);
  });

  it("supports generations CRUD with strict owner isolation", async () => {
    const { app, secCfg, clock } = makeInMemoryHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: OWNER_B, nowMs: clock.now() });

    const created = await app.fetch(
      req("POST", "/api/tools/generations", cookieA, {
        kind: "script",
        title: "Hook Script",
        prompt: "Write a 15s hook",
      }),
    );
    expect(created.status).toBe(201);
    const { generation } = (await created.json()) as { generation: { id: string } };

    expect(
      (await app.fetch(req("GET", `/api/tools/generations/${generation.id}`, cookieB))).status,
    ).toBe(403);
    expect(
      (
        await app.fetch(
          req("POST", "/api/tools/generations", cookieB, {
            kind: "script",
            title: "Steal",
            prompt: "Hijack project",
            projectId: PROJECT_A,
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await app.fetch(
          req("PATCH", `/api/tools/generations/${generation.id}`, cookieA, {
            title: "Updated",
            projectId: PROJECT_A,
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.fetch(
          req("PATCH", `/api/tools/generations/${generation.id}`, cookieA, {
            projectId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (await app.fetch(req("DELETE", `/api/tools/generations/${generation.id}`, cookieA))).status,
    ).toBe(200);
    expect(
      (await app.fetch(req("GET", `/api/tools/generations/${generation.id}`, cookieA))).status,
    ).toBe(404);
  });

  it("handles job estimate, run (reserve+settle), failure release, attach-project, and ledger", async () => {
    const okHarness = makeInMemoryHarness({ balance: 20 });
    const cookieA = await createAccessCookieHeader(okHarness.secCfg, {
      sub: OWNER_A,
      nowMs: okHarness.clock.now(),
    });

    const est = await okHarness.app.fetch(
      req("POST", "/api/tools/jobs/estimate", cookieA, { kind: "image_gen", inputJson: {} }),
    );
    expect(((await est.json()) as { estimatedCredits: number }).estimatedCredits).toBe(5);

    const runRes = await okHarness.app.fetch(
      req("POST", "/api/tools/jobs/run", cookieA, {
        kind: "image_gen",
        inputJson: { prompt: "hi" },
      }),
    );
    expect(runRes.status).toBe(200);
    const { job } = (await runRes.json()) as { job: { id: string; status: string } };
    expect(job.status).toBe("succeeded");
    expect(okHarness.ledgerEvents).toEqual(["reserve", "settle"]);
    expect(okHarness.getBalance()).toBe(15);

    const attach = await okHarness.app.fetch(
      req("POST", `/api/tools/jobs/${job.id}/attach-project`, cookieA, { projectId: PROJECT_A }),
    );
    expect(attach.status).toBe(200);

    const ledger = await okHarness.app.fetch(req("GET", "/api/tools/ledger", cookieA));
    expect(ledger.status).toBe(200);

    const failHarness = makeInMemoryHarness({ balance: 20, failRunner: true });
    const cookieF = await createAccessCookieHeader(failHarness.secCfg, {
      sub: OWNER_A,
      nowMs: failHarness.clock.now(),
    });
    const failRes = await failHarness.app.fetch(
      req("POST", "/api/tools/jobs/run", cookieF, { kind: "image_gen", inputJson: {} }),
    );
    expect(failRes.status).toBe(502);
    expect(failHarness.ledgerEvents).toEqual(["reserve", "release"]);
    expect(failHarness.getBalance()).toBe(20);

    const createFailH = makeInMemoryHarness({ balance: 20, failJobCreate: true });
    const cookieC = await createAccessCookieHeader(createFailH.secCfg, {
      sub: OWNER_A,
      nowMs: createFailH.clock.now(),
    });
    expect(
      (
        await createFailH.app.fetch(
          req("POST", "/api/tools/jobs/run", cookieC, { kind: "image_gen", inputJson: {} }),
        )
      ).status,
    ).toBe(500);
    expect(createFailH.ledgerEvents).toEqual(["reserve", "release"]);
    expect(createFailH.getBalance()).toBe(20);
  });

  it("enforces SSRF-safe stock search (rejects url overrides and untrusted media hosts)", async () => {
    const { app, secCfg, clock } = makeInMemoryHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    for (const bad of [
      "q=sky&url=https://evil.test",
      "q=https://evil.test",
      "q=ftp://evil.test",
      "q=//evil.com",
      `q=${"a".repeat(120)}`,
    ]) {
      expect((await app.fetch(req("GET", `/api/tools/stock-search?${bad}`, cookieA))).status).toBe(
        400,
      );
    }

    const ok = await app.fetch(req("GET", "/api/tools/stock-search?q=desert&kind=image", cookieA));
    expect(ok.status).toBe(200);
    const { items } = (await ok.json()) as { items: Array<{ id: string }> };
    expect(items.map((i) => i.id)).toEqual(["px-1"]);
  });
});
