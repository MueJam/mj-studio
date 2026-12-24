import { assertSafeInternalPath } from "../../routes/hard-navigation";

export const MAX_CHAT_EVENTS = 100;

export type CreationChatJobStatus =
  | "queued"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export interface CreationChatJob {
  readonly id: string;
  readonly projectId: string;
  readonly prompt: string;
  readonly status: CreationChatJobStatus;
  readonly attempt: number;
  readonly reservedCredits: number;
  readonly configJson: Readonly<Record<string, unknown>>;
  readonly resultJson: Readonly<Record<string, unknown>> | null;
  readonly errorMessage: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CreationChatEvent {
  readonly id: string;
  readonly seq: number;
  readonly eventType: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly createdAtMs: number;
}

export interface CreationChatAsset {
  readonly id: string;
  readonly projectId: string;
  readonly sha256: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly durationFlicks: number | null;
  readonly masterW: number | null;
  readonly masterH: number | null;
  readonly createdAtMs: number;
}

export interface StoryboardScene {
  readonly sceneId: string;
  readonly title: string;
  readonly narration: string;
  readonly durationSec?: number;
}

export interface ProjectDetailSummary {
  readonly id: string;
  readonly title: string;
  readonly description?: string | null;
  readonly aspectRatio?: string | null;
  readonly updatedAt?: string | null;
}

export function buildStudioHref(projectId: string): string {
  return assertSafeInternalPath(`/studio/${encodeURIComponent(projectId.trim())}`);
}

export function buildCreateChatHref(projectId: string): string {
  return assertSafeInternalPath(`/projects/${encodeURIComponent(projectId.trim())}/create`);
}

function readSseFields(block: string): {
  id: string;
  eventType: string;
  data: string;
} | null {
  let id = "";
  let eventType = "message";
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("id:")) id = line.slice(3).trim();
    else if (line.startsWith("event:")) eventType = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  return dataLines.length === 0 ? null : { id, eventType, data: dataLines.join("\n") };
}

function normalizeSsePayload(raw: unknown): Readonly<Record<string, unknown>> {
  return raw !== null && typeof raw === "object" ? (raw as Readonly<Record<string, unknown>>) : {};
}

export function parseSseBlock(block: string): CreationChatEvent | null {
  const fields = readSseFields(block);
  if (fields === null) return null;
  try {
    const parsed = JSON.parse(fields.data) as Partial<CreationChatEvent>;
    return {
      id: typeof parsed.id === "string" ? parsed.id : fields.id,
      seq: typeof parsed.seq === "number" ? parsed.seq : 0,
      eventType: typeof parsed.eventType === "string" ? parsed.eventType : fields.eventType,
      payload: normalizeSsePayload(parsed.payload),
      createdAtMs: typeof parsed.createdAtMs === "number" ? parsed.createdAtMs : 0,
    };
  } catch {
    return null;
  }
}

function toStoryboardScene(raw: unknown, index: number): StoryboardScene | null {
  if (raw === null || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const durationSec = typeof item.durationSec === "number" ? item.durationSec : undefined;
  return {
    sceneId: typeof item.sceneId === "string" ? item.sceneId : `scene-${index + 1}`,
    title: typeof item.title === "string" ? item.title : `Scene ${index + 1}`,
    narration: typeof item.narration === "string" ? item.narration : "",
    ...(durationSec !== undefined ? { durationSec } : {}),
  };
}

export function extractStoryboardScenes(job: CreationChatJob | null): readonly StoryboardScene[] {
  const source = job?.resultJson?.storyboard ?? job?.configJson?.storyboard;
  if (!Array.isArray(source)) return [];
  const scenes: StoryboardScene[] = [];
  for (let i = 0; i < source.length && scenes.length < 32; i++) {
    const scene = toStoryboardScene(source[i], i);
    if (scene !== null) scenes.push(scene);
  }
  return scenes;
}

export function appendBoundedEvents(
  existing: readonly CreationChatEvent[],
  incoming: CreationChatEvent,
  cap = MAX_CHAT_EVENTS,
): readonly CreationChatEvent[] {
  const safeCap = Math.max(1, Math.min(cap, MAX_CHAT_EVENTS));
  if (incoming.id.length > 0 && existing.some((item) => item.id === incoming.id)) {
    return existing;
  }
  const next = [...existing, incoming];
  return next.length > safeCap ? next.slice(next.length - safeCap) : next;
}

function emitParsedBlocks(
  parts: readonly string[],
  remaining: number,
  onEvent: (event: CreationChatEvent) => void,
): number {
  let emitted = 0;
  for (const part of parts) {
    if (emitted >= remaining) break;
    const event = parseSseBlock(part);
    if (event !== null) {
      onEvent(event);
      emitted++;
    }
  }
  return emitted;
}

export async function subscribeJobEvents(
  jobId: string,
  onEvent: (event: CreationChatEvent) => void,
  signal: AbortSignal,
  lastEventId?: string | null,
): Promise<void> {
  const params = new URLSearchParams({ maxEvents: String(MAX_CHAT_EVENTS) });
  if (lastEventId) params.set("lastEventId", lastEventId);
  const response = await fetch(
    `/api/creation-chat/jobs/${encodeURIComponent(jobId)}/events?${params.toString()}`,
    { credentials: "same-origin", headers: { Accept: "text/event-stream" }, signal },
  );
  if (!response.ok || !response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let seen = 0;
  try {
    while (!signal.aborted && seen < MAX_CHAT_EVENTS) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";
      seen += emitParsedBlocks(parts, MAX_CHAT_EVENTS - seen, onEvent);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function listChatJobs(projectId: string): Promise<readonly CreationChatJob[]> {
  const response = await fetch(
    `/api/creation-chat/jobs?projectId=${encodeURIComponent(projectId)}`,
    {
      credentials: "same-origin",
    },
  );
  if (!response.ok) throw new Error("Failed to load creation chat jobs.");
  const data = (await response.json()) as { jobs?: readonly CreationChatJob[] };
  return data.jobs ?? [];
}

export async function createChatJob(projectId: string, prompt: string): Promise<CreationChatJob> {
  const idempotencyKey =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `chat-${Date.now()}`;
  const response = await fetch("/api/creation-chat/jobs", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId, idempotencyKey, prompt, configJson: {} }),
  });
  if (!response.ok) throw new Error("Failed to start creation chat job.");
  const data = (await response.json()) as { job: CreationChatJob };
  return data.job;
}

export async function controlChatJob(
  jobId: string,
  action: "pause" | "resume" | "steer",
  instruction?: string,
): Promise<CreationChatJob> {
  const response = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/control`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(instruction ? { action, instruction } : { action }),
  });
  if (!response.ok) throw new Error(`Failed to ${action} job.`);
  const data = (await response.json()) as { job: CreationChatJob };
  return data.job;
}

export async function cancelChatJob(jobId: string): Promise<CreationChatJob> {
  const response = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Failed to cancel job.");
  const data = (await response.json()) as { job: CreationChatJob };
  return data.job;
}

export async function retryChatJob(jobId: string): Promise<CreationChatJob> {
  const response = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: "POST",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Failed to retry job.");
  const data = (await response.json()) as { job: CreationChatJob };
  return data.job;
}

export async function listProjectAssets(projectId: string): Promise<readonly CreationChatAsset[]> {
  const response = await fetch(
    `/api/creation-chat/projects/${encodeURIComponent(projectId)}/assets`,
    { credentials: "same-origin" },
  );
  if (!response.ok) throw new Error("Failed to load project assets.");
  const data = (await response.json()) as { assets?: readonly CreationChatAsset[] };
  return data.assets ?? [];
}

export async function getProjectDetail(projectId: string): Promise<ProjectDetailSummary> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Failed to load project details.");
  const data = (await response.json()) as { project?: ProjectDetailSummary };
  return data.project ?? { id: projectId, title: `Project ${projectId.slice(0, 8)}` };
}
