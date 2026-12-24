import type { ILedgerSqlExecutor } from "@muejam/db";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  type CreationChatAssetRecord,
  type CreationChatEventRecord,
  type CreationChatJobRecord,
  type ICreationChatAssetsRepo,
  type ICreationChatEventsRepo,
  type ICreationChatJobsRepo,
  registerCreationChatRoutes,
} from "../../src/routes/creation-chat";
import {
  type DemoStockItem,
  type DemoVoiceEntry,
  type IDemoStockSearchPort,
  type ITtsProviderPort,
  type IVoiceCatalogPort,
  registerDemoHandoffRoutes,
} from "../../src/routes/demo-handoff";
import type { IObjectStorageAdapter } from "../../src/routes/media/wasabi-adapter";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";

export const OWNER_A = "11111111-1111-4111-8111-111111111111";
export const OWNER_B = "22222222-2222-4222-8222-222222222222";
export const PROJECT_A = "33333333-3333-4333-8333-333333333333";
export const PROJECT_B = "44444444-4444-4444-8444-444444444444";

export function apiReq(
  method: string,
  path: string,
  opts?: {
    readonly body?: unknown;
    readonly cookie?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly signal?: AbortSignal;
  },
): Request {
  const headers: Record<string, string> = {
    origin: TEST_APP_ORIGIN,
    ...(opts?.headers ?? {}),
  };
  if (opts?.body !== undefined) headers["content-type"] = "application/json";
  if (opts?.cookie !== undefined) headers.cookie = opts.cookie;
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    ...(opts?.signal !== undefined ? { signal: opts.signal } : {}),
  });
}

function extractSqlParams(statement: unknown): unknown[] {
  const chunks = (statement as { queryChunks?: unknown[] })?.queryChunks ?? [];
  return chunks.filter((c) => !(c !== null && typeof c === "object" && "value" in c));
}

export function createStrictFakeLedger(initialAvailable = 100) {
  let available = initialAvailable;
  let reserved = 0;
  const holds = new Map<string, { amount: number; status: "held" | "settled" | "released" }>();
  const calls: Array<{ op: string; userId: string; jobId: string; amount?: number }> = [];
  const row = (ok: boolean, reason: string, id: string | null, replay = false) => ({
    ok,
    reason,
    ledger_id: id,
    available_after: available,
    reserved_after: reserved,
    idempotent_replay: replay,
  });
  const handleReserve = (userId: string, jobId: string, amount: number) => {
    const key = `${userId}::${jobId}`;
    calls.push({ op: "reserve", userId, jobId, amount });
    if (holds.has(key)) return row(true, "idempotent_replay", "led-r", true);
    if (available < amount) return row(false, "insufficient_credits", null);
    available -= amount;
    reserved += amount;
    holds.set(key, { amount, status: "held" });
    return row(true, "reserved", "led-1");
  };
  const handleFinalize = (userId: string, jobId: string, action: string) => {
    const key = `${userId}::${jobId}`;
    calls.push({ op: action, userId, jobId });
    const hold = holds.get(key);
    if (hold?.status !== "held") return row(false, "hold_not_found", null);
    reserved -= hold.amount;
    if (action === "release") {
      available += hold.amount;
      hold.status = "released";
      return row(true, "released", "led-2");
    }
    hold.status = "settled";
    return row(true, "settled", "led-3");
  };
  const sql: ILedgerSqlExecutor = {
    async query<T>(statement: unknown): Promise<readonly T[]> {
      const params = extractSqlParams(statement);
      const userId = String(params[0] ?? "");
      const jobId = String(params[1] ?? "");
      const isReserve = JSON.stringify(statement).includes("reserve_credits");
      return [
        (isReserve
          ? handleReserve(userId, jobId, Number(params[2] ?? 0))
          : handleFinalize(userId, jobId, String(params[2] ?? ""))) as T,
      ];
    },
  };
  return { sql, calls, holds, getAvailable: () => available, getReserved: () => reserved };
}

export function createMemoryObjectStorage(): IObjectStorageAdapter & {
  readonly objects: Map<string, { bytes: Uint8Array; contentType: string }>;
} {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    objects,
    presignPut: async () => {
      throw new Error("not used");
    },
    presignGet: async () => {
      throw new Error("not used");
    },
    async headObject(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        contentLength: entry.bytes.byteLength,
        contentType: entry.contentType,
        checksumSha256Base64: null,
        etag: null,
      };
    },
    async putObject({ key, bytes, contentType }) {
      objects.set(key, { bytes: new Uint8Array(bytes), contentType });
    },
    async getObject(key, maxBytes) {
      const entry = objects.get(key);
      if (!entry) return null;
      if (entry.bytes.byteLength > maxBytes) {
        throw new Error(`Object exceeds maxBytes (${maxBytes}).`);
      }
      return {
        body: new Uint8Array(entry.bytes),
        contentType: entry.contentType,
        contentLength: entry.bytes.byteLength,
      };
    },
    async deleteObject(key) {
      objects.delete(key);
    },
  };
}

export function createChatDemoHarness(opts?: {
  readonly initialCredits?: number;
  readonly defaultJobCredits?: number;
  readonly maxSseEvents?: number;
  readonly failTts?: boolean;
  readonly failVoiceCatalog?: boolean;
  readonly stockItems?: readonly DemoStockItem[];
}) {
  const env = createTestEnv();
  const config = loadEdgeSecurityConfig(env);
  const clock = createTestClock(1_760_000_000_000);
  const ledger = createStrictFakeLedger(opts?.initialCredits ?? 100);
  const storage = createMemoryObjectStorage();
  const timeline: string[] = [];

  const jobs = new Map<string, CreationChatJobRecord>();
  const events = new Map<string, CreationChatEventRecord[]>();
  const assets = new Map<string, CreationChatAssetRecord[]>([
    [
      `${OWNER_A}::${PROJECT_A}`,
      [
        {
          id: "55555555-5555-4555-8555-555555555555",
          projectId: PROJECT_A,
          ownerId: OWNER_A,
          sha256: "a".repeat(64),
          mediaType: "video/mp4",
          sizeBytes: 2048,
          durationFlicks: 705_600_000,
          masterW: 1920,
          masterH: 1080,
          createdAtMs: clock.now(),
        },
      ],
    ],
  ]);
  const projectsByOwner = new Map<string, Set<string>>([
    [OWNER_A, new Set([PROJECT_A])],
    [OWNER_B, new Set([PROJECT_B])],
  ]);

  let seq = 0;
  const jobsRepo: ICreationChatJobsRepo = {
    async listByOwner(ownerId, filter) {
      return [...jobs.values()].filter(
        (j) =>
          j.ownerId === ownerId &&
          (filter?.projectId === undefined || j.projectId === filter.projectId) &&
          (filter?.status === undefined || j.status === filter.status),
      );
    },
    async findByIdForOwner(ownerId, jobId) {
      const j = jobs.get(jobId);
      return j && j.ownerId === ownerId ? j : null;
    },
    async findByOwnerAndIdempotencyKey(ownerId, idempotencyKey) {
      return (
        [...jobs.values()].find(
          (j) => j.ownerId === ownerId && j.idempotencyKey === idempotencyKey,
        ) ?? null
      );
    },
    async claimRunningSlot(input) {
      timeline.push("claimRunningSlot");
      const dup = [...jobs.values()].find(
        (j) =>
          j.ownerId === input.ownerId &&
          j.idempotencyKey === input.idempotencyKey &&
          j.status === "running",
      );
      if (dup) return "conflict";
      const id = `00000000-0000-4000-9000-${String(++seq).padStart(12, "0")}`;
      const now = clock.now();
      const rec: CreationChatJobRecord = {
        id,
        ownerId: input.ownerId,
        projectId: input.projectId,
        idempotencyKey: input.idempotencyKey,
        prompt: input.prompt,
        status: "running",
        attempt: 1,
        reservedCredits: 0,
        reservationKey: null,
        configJson: input.configJson,
        resultJson: null,
        errorCode: null,
        errorMessage: null,
        createdAtMs: now,
        updatedAtMs: now,
        completedAtMs: null,
      };
      jobs.set(id, rec);
      return rec;
    },
    async attachReservation(ownerId, jobId, reservationKey, reservedCredits) {
      const prev = jobs.get(jobId);
      if (!prev || prev.ownerId !== ownerId) return null;
      const updated = { ...prev, reservationKey, reservedCredits, updatedAtMs: clock.now() };
      jobs.set(jobId, updated);
      return updated;
    },
    async updateForOwner(ownerId, jobId, patch) {
      const prev = jobs.get(jobId);
      if (!prev || prev.ownerId !== ownerId) return null;
      const updated = { ...prev, ...patch, updatedAtMs: clock.now() };
      jobs.set(jobId, updated);
      return updated;
    },
    async deleteForOwner(ownerId, jobId) {
      const prev = jobs.get(jobId);
      if (!prev || prev.ownerId !== ownerId) return false;
      return jobs.delete(jobId);
    },
  };

  const eventsRepo: ICreationChatEventsRepo = {
    async listAfterCursor(ownerId, jobId, lastEventId, limit) {
      const list = (events.get(jobId) ?? []).filter((e) => e.ownerId === ownerId);
      const startIdx =
        lastEventId === null ? 0 : Math.max(0, list.findIndex((e) => e.id === lastEventId) + 1);
      return list.slice(startIdx, startIdx + limit);
    },
  };

  const assetsRepo: ICreationChatAssetsRepo = {
    async projectExistsForOwner(projectId, ownerId) {
      return projectsByOwner.get(ownerId)?.has(projectId) ?? false;
    },
    async listProjectAssets(ownerId, projectId) {
      return assets.get(`${ownerId}::${projectId}`) ?? [];
    },
  };

  const ttsProvider: ITtsProviderPort = {
    async synthesize({ outputMimeType }) {
      if (opts?.failTts) throw new Error("secret vendor stack trace");
      return {
        audioBytes: new Uint8Array([0x49, 0x44, 0x33]),
        mimeType: outputMimeType,
        sampleRateHz: 24_000,
        durationMs: 1200,
      };
    },
  };

  const voices: readonly DemoVoiceEntry[] = [
    {
      voiceId: "egy-narrator-1",
      displayNameAr: "راوي مصري",
      displayNameEn: "Egyptian Narrator",
      dialect: "ar-EG",
      gender: "male",
      styleTags: ["warm", "documentary"],
    },
  ];
  const voiceCatalog: IVoiceCatalogPort = {
    async listVoices(filter) {
      if (opts?.failVoiceCatalog) throw new Error("catalog down");
      return filter?.dialect ? voices.filter((v) => v.dialect === filter.dialect) : voices;
    },
  };

  const stockSearch: IDemoStockSearchPort = {
    async search() {
      return (
        opts?.stockItems ?? [
          {
            id: "st-ok",
            provider: "pexels",
            kind: "video",
            previewUrl: "https://images.pexels.com/photos/123.jpg",
            mediaUrl: "https://videos.pexels.com/video-files/123.mp4",
            tags: ["nile"],
            author: "creator",
          },
          {
            id: "st-ssrf",
            provider: "evil",
            kind: "video",
            previewUrl: "http://169.254.169.254/latest/meta-data",
            mediaUrl: "https://evil.example.com/payload.mp4",
            tags: ["ssrf"],
            author: "attacker",
          },
        ]
      );
    },
  };

  const trackedSql: ILedgerSqlExecutor = {
    async query<T>(statement: Parameters<ILedgerSqlExecutor["query"]>[0]): Promise<readonly T[]> {
      if (JSON.stringify(statement).includes("reserve_credits")) {
        timeline.push("reserveCredits");
      }
      return ledger.sql.query<T>(statement);
    },
  };

  const app = createEdgeSecurityApp({
    config,
    nowFn: clock.now,
  });

  registerCreationChatRoutes(app, {
    jobsRepo,
    eventsRepo,
    assetsRepo,
    sql: trackedSql,
    defaultJobCredits: opts?.defaultJobCredits ?? 10,
    ...(opts?.maxSseEvents !== undefined ? { maxSseEvents: opts.maxSseEvents } : {}),
  });

  registerDemoHandoffRoutes(app, {
    storage,
    projectExistsForOwner: (projectId, ownerId) =>
      assetsRepo.projectExistsForOwner(projectId, ownerId),
    ttsProvider,
    voiceCatalog,
    stockSearch,
    nowFn: clock.now,
  });

  const cookieFor = (ownerId: string) =>
    createAccessCookieHeader(config, { sub: ownerId, nowMs: clock.now() });

  return { app, ledger, storage, jobs, events, timeline, cookieFor };
}
