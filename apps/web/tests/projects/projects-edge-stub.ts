import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { freePort } from "../routes/next-foundation-helpers";

export interface ProjectsStubState {
  templatesMode: "ok" | "unmounted";
  creationMode: "ok" | "insufficient_credits" | "unmounted";
  useTemplateCalls: number;
  projects: Array<Record<string, unknown>>;
  jobs: Array<Record<string, unknown>>;
}

export interface ProjectsEdgeStub {
  readonly origin: string;
  readonly state: ProjectsStubState;
  close(): Promise<void>;
}

const DEMO_TEMPLATE_ID = "550e8400-e29b-41d4-a716-446655440099";
const DEMO_PROJECT_ID = "550e8400-e29b-41d4-a716-446655440001";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk: Buffer) => {
      data += chunk.toString("utf8");
    });
    req.on("end", () => resolve(data));
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function demoTemplate() {
  return {
    id: DEMO_TEMPLATE_ID,
    ownerId: "user-1",
    name: "Cairo Shorts",
    description: "Vertical launch reel",
    category: "shorts",
    isPublic: false,
    useCount: 1,
    durationFlicks: 705_600_000,
    widthPx: 1080,
    heightPx: 1920,
    fpsNum: 30,
    fpsDen: 1,
    snapshotJson: {},
    createdAt: "2026-12-20T10:00:00Z",
    updatedAt: "2026-12-20T10:00:00Z",
  };
}

function handleAuth(req: IncomingMessage, res: ServerResponse): boolean {
  const url = req.url ?? "/";
  if (!url.startsWith("/api/auth/me")) return false;
  const cookie = String(req.headers.cookie ?? "");
  if (!cookie.includes("muejam_test_session=valid")) {
    sendJson(res, 401, {});
    return true;
  }
  sendJson(res, 200, {
    user: {
      id: "user-1",
      email: "creator@muejam.com",
      displayName: "Youssef",
      avatarUrl: null,
      mfaEnabled: false,
      roles: ["user"],
    },
  });
  return true;
}

function buildCreatedProject(raw: Record<string, unknown>) {
  return {
    id: DEMO_PROJECT_ID,
    title: String(raw.title ?? "Untitled"),
    description: "",
    width: Number(raw.width ?? 1920),
    height: Number(raw.height ?? 1080),
    fpsNum: Number(raw.fpsNum ?? 30),
    fpsDen: Number(raw.fpsDen ?? 1),
    colorSpace: String(raw.colorSpace ?? "rec709"),
    audioSampleRate: Number(raw.audioSampleRate ?? 48000),
    timelineRev: 1,
    updatedAt: "2026-12-25T10:00:00Z",
  };
}

async function handleCreateProject(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): Promise<void> {
  const raw = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
  const created = buildCreatedProject(raw);
  state.projects = [created, ...state.projects.filter((p) => p.id !== created.id)];
  sendJson(res, 201, { project: created });
}

function handleGetProject(url: string, res: ServerResponse, state: ProjectsStubState): void {
  const id = decodeURIComponent(url.slice("/api/projects/".length));
  const found = state.projects.find((p) => p.id === id);
  sendJson(res, found ? 200 : 404, found ? { project: found } : { error: { code: "not_found" } });
}

async function handleProjects(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): Promise<boolean> {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  if (url === "/api/usage") {
    sendJson(res, 200, {
      availableCredits: 250,
      reservedCredits: 10,
      freeRunsUsedThisMonth: 1,
      freeRunsLimit: 5,
      planTier: "free",
    });
    return true;
  }
  if (url === "/api/projects" && req.method === "GET") {
    sendJson(res, 200, { projects: state.projects });
    return true;
  }
  if (url === "/api/projects" && req.method === "POST") {
    await handleCreateProject(req, res, state);
    return true;
  }
  if (url.startsWith("/api/projects/") && req.method === "GET") {
    handleGetProject(url, res, state);
    return true;
  }
  return false;
}

function handleTemplates(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): boolean {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  if (!url.startsWith("/api/templates")) return false;
  if (state.templatesMode === "unmounted") {
    sendJson(res, 404, { error: { code: "not_found" } });
    return true;
  }
  if (url === "/api/templates" && req.method === "GET") {
    sendJson(res, 200, { templates: [demoTemplate()] });
    return true;
  }
  if (url.endsWith("/use") && req.method === "POST") {
    state.useTemplateCalls += 1;
    const tpl = demoTemplate();
    sendJson(res, 200, {
      template: tpl,
      projectPayload: {
        sourceTemplateId: tpl.id,
        title: tpl.name,
        durationFlicks: tpl.durationFlicks,
        widthPx: tpl.widthPx,
        heightPx: tpl.heightPx,
        fpsNum: tpl.fpsNum,
        fpsDen: tpl.fpsDen,
        snapshotJson: tpl.snapshotJson,
      },
    });
    return true;
  }
  return false;
}

function sendSseEvents(res: ServerResponse): void {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
  });
  const ev1 = {
    id: "e1",
    seq: 1,
    eventType: "progress",
    payload: { message: "Drafting storyboard" },
    createdAtMs: 1,
  };
  const ev2 = {
    id: "e2",
    seq: 2,
    eventType: "completed",
    payload: { message: "Ready" },
    createdAtMs: 2,
  };
  res.write(`id: e1\nevent: progress\ndata: ${JSON.stringify(ev1)}\n\n`);
  res.end(`id: e2\nevent: completed\ndata: ${JSON.stringify(ev2)}\n\n`);
}

async function handleCreateJob(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): Promise<void> {
  if (state.creationMode === "insufficient_credits") {
    sendJson(res, 402, { error: { code: "insufficient_credits" } });
    return;
  }
  const raw = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
  const job = {
    id: "job-1",
    projectId: String(raw.projectId ?? DEMO_PROJECT_ID),
    prompt: String(raw.prompt ?? ""),
    status: "completed",
    attempt: 1,
    reservedCredits: 10,
    configJson: {},
    resultJson: {
      storyboard: [
        { sceneId: "s1", title: "Hook", narration: "Welcome to Muejam", durationSec: 3 },
        { sceneId: "s2", title: "Demo", narration: "Edit fast", durationSec: 5 },
      ],
    },
    errorMessage: null,
    createdAtMs: 1,
    updatedAtMs: 2,
  };
  state.jobs = [job];
  sendJson(res, 201, { job });
}

async function handleCreation(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): Promise<boolean> {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  if (!url.startsWith("/api/creation-chat/")) return false;
  if (state.creationMode === "unmounted") {
    sendJson(res, 404, { error: { code: "not_found" } });
    return true;
  }
  if (url.endsWith("/assets")) {
    sendJson(res, 200, { projectId: DEMO_PROJECT_ID, assets: [] });
    return true;
  }
  if (url.endsWith("/events")) {
    sendSseEvents(res);
    return true;
  }
  if (url === "/api/creation-chat/jobs" && req.method === "GET") {
    sendJson(res, 200, { jobs: state.jobs });
    return true;
  }
  if (url === "/api/creation-chat/jobs" && req.method === "POST") {
    await handleCreateJob(req, res, state);
    return true;
  }
  return false;
}

async function routeStubRequest(
  req: IncomingMessage,
  res: ServerResponse,
  state: ProjectsStubState,
): Promise<void> {
  if (handleAuth(req, res)) return;
  if (await handleProjects(req, res, state)) return;
  if (handleTemplates(req, res, state)) return;
  if (await handleCreation(req, res, state)) return;
  sendJson(res, 404, { error: { code: "not_found" } });
}

export async function startProjectsEdgeStub(): Promise<ProjectsEdgeStub> {
  const state: ProjectsStubState = {
    templatesMode: "ok",
    creationMode: "ok",
    useTemplateCalls: 0,
    projects: [],
    jobs: [],
  };
  const server = createServer((req, res) => {
    void routeStubRequest(req, res, state);
  });
  const port = await freePort();
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export const STUB_IDS = { templateId: DEMO_TEMPLATE_ID, projectId: DEMO_PROJECT_ID } as const;
