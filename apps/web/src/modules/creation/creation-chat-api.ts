import { z } from "zod";

export const MAX_CHAT_EVENTS = 100;
export const MAX_SSE_FRAMES = 1_000;
export const MAX_SSE_BUFFER_BYTES = 65_536;
export const MAX_STORYBOARD_SCENES = 32;

const JOB_STATUSES = ["queued", "running", "paused", "completed", "failed", "cancelled"] as const;

export type CreationChatJobStatus = (typeof JOB_STATUSES)[number];
export type CreationChatControlAction = "pause" | "resume" | "steer";

const jobSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  prompt: z.string(),
  status: z.enum(JOB_STATUSES),
  attempt: z.number().finite(),
  reservedCredits: z.number().finite(),
  configJson: z.record(z.unknown()).default({}),
  resultJson: z.record(z.unknown()).nullable().default(null),
  errorMessage: z.string().nullable().default(null),
  createdAtMs: z.number().finite(),
  updatedAtMs: z.number().finite(),
});

const eventSchema = z.object({
  id: z.string().min(1),
  seq: z.number().finite(),
  eventType: z.string().min(1),
  payload: z.record(z.unknown()).default({}),
  createdAtMs: z.number().finite(),
});

const assetSchema = z.object({
  id: z.string().min(1),
  sha256: z.string().min(1),
  mediaType: z.string().min(1),
  sizeBytes: z.number().finite(),
  durationFlicks: z.number().finite().nullable().default(null),
  masterW: z.number().finite().nullable().default(null),
  masterH: z.number().finite().nullable().default(null),
});

const sceneSchema = z.object({
  sceneId: z.string().min(1),
  title: z.string().min(1),
  narration: z.string().default(""),
  durationSec: z.number().finite().nonnegative().default(0),
});

export type CreationChatJob = z.infer<typeof jobSchema>;
export type CreationChatEvent = z.infer<typeof eventSchema>;
export type CreationChatAsset = z.infer<typeof assetSchema>;
export type StoryboardScene = z.infer<typeof sceneSchema>;

export type CreationApiFailure =
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "insufficient_credits" }
  | { readonly kind: "conflict" }
  | { readonly kind: "error" };

function mapStatus(status: number): CreationApiFailure {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 402) return { kind: "insufficient_credits" };
  if (status === 409) return { kind: "conflict" };
  if (status === 404 || status === 503) return { kind: "unavailable" };
  return { kind: "error" };
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function appendBoundedEvents(
  current: readonly CreationChatEvent[],
  next: CreationChatEvent,
  cap: number = MAX_CHAT_EVENTS,
): readonly CreationChatEvent[] {
  if (next.id.length > 0 && current.some((item) => item.id === next.id)) return current;
  const combined = [...current, next];
  return combined.length <= cap ? combined : combined.slice(combined.length - cap);
}

export function extractStoryboardScenes(job: CreationChatJob): readonly StoryboardScene[] {
  const raw = job.resultJson?.storyboard ?? job.configJson?.storyboard;
  if (!Array.isArray(raw)) return [];
  const scenes: StoryboardScene[] = [];
  for (const item of raw) {
    if (scenes.length >= MAX_STORYBOARD_SCENES) break;
    const parsed = sceneSchema.safeParse(item);
    if (parsed.success) scenes.push(parsed.data);
  }
  return scenes;
}

export async function listChatJobs(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  { readonly kind: "ok"; readonly jobs: readonly CreationChatJob[] } | CreationApiFailure
> {
  try {
    const res = await fetchImpl(
      `/api/creation-chat/jobs?projectId=${encodeURIComponent(projectId)}`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      },
    );
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ jobs: z.array(jobSchema) }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", jobs: parsed.data.jobs } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function createChatJob(
  projectId: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  idempotencyKey: string = makeIdempotencyKey(),
): Promise<{ readonly kind: "ok"; readonly job: CreationChatJob } | CreationApiFailure> {
  try {
    const res = await fetchImpl("/api/creation-chat/jobs", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId, idempotencyKey, prompt }),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: jobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function controlChatJob(
  jobId: string,
  action: CreationChatControlAction,
  instruction?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly job: CreationChatJob } | CreationApiFailure> {
  try {
    const body = instruction ? { action, instruction } : { action };
    const res = await fetchImpl(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/control`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: jobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function cancelChatJob(
  jobId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly job: CreationChatJob } | CreationApiFailure> {
  try {
    const res = await fetchImpl(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: jobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function retryChatJob(
  jobId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly job: CreationChatJob } | CreationApiFailure> {
  try {
    const res = await fetchImpl(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: jobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function listProjectAssets(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  { readonly kind: "ok"; readonly assets: readonly CreationChatAsset[] } | CreationApiFailure
> {
  try {
    const res = await fetchImpl(
      `/api/creation-chat/projects/${encodeURIComponent(projectId)}/assets`,
      { method: "GET", credentials: "same-origin", cache: "no-store" },
    );
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ assets: z.array(assetSchema) }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", assets: parsed.data.assets } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

function parseSseBlock(block: string): CreationChatEvent | null {
  const dataLines: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine.startsWith("data:")) dataLines.push(rawLine.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  try {
    const parsed = eventSchema.safeParse(JSON.parse(dataLines.join("\n")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function emitSseBlocks(
  blocks: readonly string[],
  framesRead: number,
  onEvent: (event: CreationChatEvent) => void,
): number {
  let count = framesRead;
  for (const block of blocks) {
    if (count >= MAX_SSE_FRAMES) break;
    const parsed = parseSseBlock(block);
    if (parsed) {
      onEvent(parsed);
      count += 1;
    }
  }
  return count;
}

function splitSseBuffer(buffer: string): {
  readonly parts: readonly string[];
  readonly rest: string;
} {
  const parts = buffer.replace(/\r\n/g, "\n").split("\n\n");
  return { parts, rest: parts.pop() ?? "" };
}

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: CreationChatEvent) => void,
  signal: AbortSignal,
): Promise<{ readonly kind: "ok" } | CreationApiFailure> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();
  let buffer = "";
  let framesRead = 0;
  try {
    while (!signal.aborted && framesRead < MAX_SSE_FRAMES) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      if (encoder.encode(buffer).byteLength > MAX_SSE_BUFFER_BYTES) return { kind: "error" };
      const { parts, rest } = splitSseBuffer(buffer);
      buffer = rest;
      framesRead = emitSseBlocks(parts, framesRead, onEvent);
    }
    const tail = (buffer + decoder.decode()).trim();
    if (!signal.aborted && tail.length > 0) emitSseBlocks([tail], framesRead, onEvent);
    return { kind: "ok" };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function subscribeJobEvents(
  jobId: string,
  onEvent: (event: CreationChatEvent) => void,
  signal: AbortSignal,
  lastEventId: string | null = null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok" } | CreationApiFailure> {
  const headers: Record<string, string> = { accept: "text/event-stream" };
  if (lastEventId) headers["last-event-id"] = lastEventId;
  try {
    const res = await fetchImpl(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/events`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers,
      signal,
    });
    if (!res.ok) return mapStatus(res.status);
    if (!res.body) return { kind: "error" };
    return await readSseStream(res.body, onEvent, signal);
  } catch {
    return signal.aborted ? { kind: "ok" } : { kind: "error" };
  }
}
