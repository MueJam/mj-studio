import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { freePort } from "../routes/next-foundation-helpers";

export interface ToolsStubState {
  mode: "ok" | "unmounted" | "insufficient_credits" | "fail_once" | "slow";
  failedOnce: boolean;
  toolsCalls: string[];
  jobs: Array<Record<string, unknown>>;
}

export interface ToolsEdgeStub {
  readonly origin: string;
  readonly state: ToolsStubState;
  close(): Promise<void>;
}

const DEMO_PROJECT_ID = "550e8400-e29b-41d4-a716-446655440077";
const DEMO_JOB_ID = "550e8400-e29b-41d4-a716-446655440088";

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

function handleAuth(req: IncomingMessage, res: ServerResponse): boolean {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  if (url === "/api/auth/get-session") {
    sendJson(res, 200, null);
    return true;
  }
  if (url !== "/api/auth/me") return false;
  if (!String(req.headers.cookie ?? "").includes("muejam_test_session=valid")) {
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

function handleProjects(req: IncomingMessage, res: ServerResponse): boolean {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  const project = {
    id: DEMO_PROJECT_ID,
    title: "Cairo Launch",
    updatedAt: "2026-12-25T10:00:00Z",
  };
  if (url === "/api/projects") {
    sendJson(res, 200, { projects: [project] });
    return true;
  }
  if (url === `/api/projects/${DEMO_PROJECT_ID}`) {
    sendJson(res, 200, { project });
    return true;
  }
  return false;
}

function makeJob(raw: Record<string, unknown>, status: string) {
  const now = Date.now();
  return {
    id: DEMO_JOB_ID,
    kind: String(raw.kind ?? "script_gen"),
    status,
    inputJson: (raw.inputJson as Record<string, unknown>) ?? {},
    outputJson: status === "succeeded" ? { script: "Hook -> Demo -> CTA" } : null,
    errorCode: status === "failed" ? "tool_execution_failed" : null,
    estimatedCredits: 10,
    actualCredits: status === "succeeded" ? 10 : 0,
    attachedProjectId: null,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

async function handleRunJob(
  req: IncomingMessage,
  res: ServerResponse,
  state: ToolsStubState,
): Promise<void> {
  const raw = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
  if (state.mode === "insufficient_credits") {
    sendJson(res, 402, { error: { code: "insufficient_credits" } });
    return;
  }
  if (state.mode === "fail_once" && !state.failedOnce) {
    state.failedOnce = true;
    state.jobs = [makeJob(raw, "failed")];
    sendJson(res, 502, { error: { code: "tool_execution_failed" } });
    return;
  }
  if (state.mode === "slow") {
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  const job = makeJob(raw, "succeeded");
  state.jobs = [job];
  sendJson(res, 200, { job, creditsUsed: 10, availableAfter: 190 });
}

async function handleAttachJob(
  req: IncomingMessage,
  res: ServerResponse,
  state: ToolsStubState,
): Promise<void> {
  const raw = JSON.parse((await readBody(req)) || "{}") as { projectId?: string };
  const current = state.jobs[0] ?? makeJob({}, "succeeded");
  const updated = { ...current, attachedProjectId: raw.projectId ?? DEMO_PROJECT_ID };
  state.jobs = [updated];
  sendJson(res, 200, { job: updated });
}

function sendDemoStock(res: ServerResponse): void {
  sendJson(res, 200, {
    items: [
      {
        id: "sfx-1",
        provider: "pixabay",
        kind: "sfx",
        previewUrl: "https://cdn.pixabay.com/audio/preview-1.mp3",
        mediaUrl: "https://cdn.pixabay.com/audio/media-1.mp3",
        durationSec: 4,
        tags: ["whoosh", "transition"],
        author: "SoundLab",
      },
    ],
  });
}

async function handleTools(
  req: IncomingMessage,
  res: ServerResponse,
  state: ToolsStubState,
): Promise<boolean> {
  const url = (req.url ?? "/").split("?")[0] ?? "/";
  if (!url.startsWith("/api/tools/")) return false;
  state.toolsCalls.push(`${req.method ?? "GET"} ${url}`);
  if (state.mode === "unmounted") {
    sendJson(res, 404, { error: { code: "not_found" } });
    return true;
  }
  const routes: Record<string, () => Promise<void> | void> = {
    "/api/tools/jobs": () => sendJson(res, 200, { jobs: state.jobs }),
    "/api/tools/jobs/estimate": () =>
      sendJson(res, 200, { kind: "script_gen", estimatedCredits: 12 }),
    "/api/tools/jobs/run": () => handleRunJob(req, res, state),
    "/api/tools/stock-search": () => sendDemoStock(res),
  };
  const handler = url.endsWith("/attach-project")
    ? () => handleAttachJob(req, res, state)
    : routes[url];
  if (!handler) return false;
  await handler();
  return true;
}

async function routeRequest(
  req: IncomingMessage,
  res: ServerResponse,
  state: ToolsStubState,
): Promise<void> {
  if (handleAuth(req, res) || handleProjects(req, res)) return;
  if (await handleTools(req, res, state)) return;
  sendJson(res, 404, { error: { code: "not_found" } });
}

export async function startToolsEdgeStub(): Promise<ToolsEdgeStub> {
  const state: ToolsStubState = {
    mode: "ok",
    failedOnce: false,
    toolsCalls: [],
    jobs: [],
  };
  const server = createServer((req, res) => {
    void routeRequest(req, res, state);
  });
  const port = await freePort();
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export const TOOLS_STUB_IDS = { projectId: DEMO_PROJECT_ID, jobId: DEMO_JOB_ID } as const;
