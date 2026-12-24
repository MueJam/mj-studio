import type { ILedgerSqlExecutor } from "@muejam/db";
import { compileCreativePlanToDeltaBundle } from "../../../../packages/ai/src/director/index";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  type CreativePlanRequestRecord,
  type ICreativePlanRequestRepo,
  registerCreativeBrainRoutes,
} from "../../src/routes/ai/creative-brain";
import { registerDirectorRoutes } from "../../src/routes/ai/director";
import {
  type DirectorJobRecord,
  type IDirectorJobsRepo,
  registerDirectorJobRoutes,
} from "../../src/routes/ai/director-jobs";
import { createTestClock, createTestEnv, TEST_APP_ORIGIN } from "../security/helpers";

export const OWNER_A = "11111111-1111-4111-8111-111111111111";
export const OWNER_B = "22222222-2222-4222-8222-222222222222";
export const PROJECT_ID = "33333333-3333-4333-8333-333333333333";

const SAMPLE_DRAFT = {
  planId: "plan-demo",
  title: "Cairo Story",
  summary: "Short editorial reel",
  aspectRatio: "16:9" as const,
  scenes: [
    {
      sceneId: "s1",
      title: "Opening",
      narration: "Welcome to Cairo.",
      visualPrompt: "Golden hour Nile skyline",
      durationSec: 5,
      assetSlots: [{ slotId: "slot-1", kind: "video" as const, query: "nile skyline" }],
    },
  ],
};

export function aiReq(method: string, path: string, body?: unknown, cookie?: string): Request {
  const headers: Record<string, string> = { origin: TEST_APP_ORIGIN };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie !== undefined) headers.cookie = cookie;
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function extractSqlParams(statement: unknown): unknown[] {
  const chunks = (statement as { queryChunks?: unknown[] })?.queryChunks ?? [];
  return chunks.filter((c) => !(c !== null && typeof c === "object" && "value" in c));
}

export function createFakeLedger(initialAvailable = 100) {
  let available = initialAvailable;
  let reserved = 0;
  const holds = new Map<string, { amount: number; status: "held" | "settled" | "released" }>();
  const calls: Array<{ op: string; key: string }> = [];
  const row = (ok: boolean, reason: string, id: string | null, replay = false) => ({
    ok,
    reason,
    ledger_id: id,
    available_after: available,
    reserved_after: reserved,
    idempotent_replay: replay,
  });
  const handleReserve = (key: string, amount: number) => {
    calls.push({ op: "reserve", key });
    if (holds.has(key)) return row(true, "idempotent_replay", "led-r", true);
    if (available < amount) return row(false, "insufficient_credits", null);
    available -= amount;
    reserved += amount;
    holds.set(key, { amount, status: "held" });
    return row(true, "reserved", "led-1");
  };
  const handleFinalize = (key: string, action: string) => {
    calls.push({ op: action, key });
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
      const key = `${String(params[0] ?? "")}::${String(params[1] ?? "")}`;
      const isReserve = JSON.stringify(statement).includes("reserve_credits");
      return [
        (isReserve
          ? handleReserve(key, Number(params[2] ?? 0))
          : handleFinalize(key, String(params[2] ?? ""))) as T,
      ];
    },
  };
  return { sql, calls, holds, getAvailable: () => available, getReserved: () => reserved };
}

function createMemoryPlanRepo(opts?: { failMarkCompleted?: boolean }): ICreativePlanRequestRepo {
  const rows = new Map<string, CreativePlanRequestRecord>();
  let seq = 0;
  const keyOf = (o: string, k: string) => `${o}::${k}`;
  const find = (ownerId: string, id: string) =>
    [...rows.entries()].find(([, v]) => v.ownerId === ownerId && v.id === id);
  return {
    findByOwnerAndIdempotencyKey: async (o, k) => rows.get(keyOf(o, k)) ?? null,
    async createRunning(input) {
      const k = keyOf(input.ownerId, input.idempotencyKey);
      const prev = rows.get(k);
      if (prev?.status === "running") return "conflict";
      const now = Date.now();
      const rec: CreativePlanRequestRecord = {
        id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`,
        ...input,
        status: "running",
        revisionNumber: (prev?.revisionNumber ?? 0) + 1,
        planJson: null,
        validationJson: null,
        telemetryJson: null,
        errorCode: null,
        errorMessage: null,
        createdAtMs: now,
        updatedAtMs: now,
        completedAtMs: null,
      };
      rows.set(k, rec);
      return rec;
    },
    async markCompleted(ownerId, id, plan, telemetryJson) {
      if (opts?.failMarkCompleted) throw new Error("db write failed");
      const hit = find(ownerId, id);
      if (!hit) return null;
      const done: CreativePlanRequestRecord = {
        ...hit[1],
        status: "completed",
        planJson: plan,
        telemetryJson,
        updatedAtMs: Date.now(),
        completedAtMs: Date.now(),
      };
      rows.set(hit[0], done);
      return done;
    },
    async markFailed(ownerId, id, errorCode, errorMessage) {
      const hit = find(ownerId, id);
      if (hit) rows.set(hit[0], { ...hit[1], status: "failed", errorCode, errorMessage });
    },
  };
}

function createMemoryJobsRepo(): IDirectorJobsRepo {
  const rows = new Map<string, DirectorJobRecord>();
  let seq = 0;
  return {
    async listByOwner(ownerId, filter) {
      return [...rows.values()].filter(
        (j) =>
          j.ownerId === ownerId &&
          (!filter?.projectId || j.projectId === filter.projectId) &&
          (!filter?.status || j.status === filter.status),
      );
    },
    findByIdForOwner: async (o, id) => {
      const rec = rows.get(id);
      return rec?.ownerId === o ? rec : null;
    },
    async create(input) {
      const now = Date.now();
      const rec: DirectorJobRecord = {
        id: `44444444-4444-4444-8444-${String(++seq).padStart(12, "0")}`,
        ...input,
        status: "queued",
        stage: "understanding",
        progressPct: 0,
        resultJson: null,
        errorCode: null,
        errorMessage: null,
        createdAtMs: now,
        updatedAtMs: now,
        completedAtMs: null,
      };
      rows.set(rec.id, rec);
      return rec;
    },
    async updateForOwner(ownerId, jobId, patch) {
      const rec = rows.get(jobId);
      if (!rec || rec.ownerId !== ownerId) return null;
      const next: DirectorJobRecord = { ...rec, ...patch, updatedAtMs: Date.now() };
      rows.set(jobId, next);
      return next;
    },
    deleteForOwner: async (o, id) => {
      const rec = rows.get(id);
      return rec?.ownerId === o ? rows.delete(id) : false;
    },
  };
}

export function buildDirectorTestHarness(options?: {
  shouldFailPlan?: boolean;
  failMarkCompleted?: boolean;
  failVoices?: boolean;
  planHook?: () => Promise<void>;
}) {
  const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
  const ledger = createFakeLedger(100);
  let llmCalls = 0;

  registerCreativeBrainRoutes(app, {
    planner: {
      async plan() {
        llmCalls += 1;
        if (options?.planHook) await options.planHook();
        if (options?.shouldFailPlan) throw new Error("upstream boom");
        return SAMPLE_DRAFT;
      },
    },
    resolver: {
      async resolveSlot(_ownerId, slot) {
        return { slotId: slot.slotId, source: "owned", resolvedAssetId: "owned-1" };
      },
    },
    planRepo: createMemoryPlanRepo({ failMarkCompleted: options?.failMarkCompleted }),
    sql: ledger.sql,
    compilePlan: (plan, opts) => compileCreativePlanToDeltaBundle(plan, opts),
  });

  registerDirectorRoutes(app, {
    voices: {
      async listActiveVoices() {
        if (options?.failVoices) throw new Error("voices down");
        return [
          {
            voiceId: "egy-01",
            provider: "elevenlabs",
            displayNameAr: "أحمد",
            displayNameEn: "Ahmed",
            dialect: "egyptian_cairo",
            gender: "male",
            styleTags: ["warm"],
            isActive: true,
          },
        ];
      },
    },
    analyzer: {
      async analyzeAsset(_ownerId, input) {
        return {
          assetId: input.assetId,
          summary: "Clean",
          tags: ["studio"],
          mood: "calm",
          suggestedUse: "intro",
        };
      },
      async analyzeReferenceVideo() {
        return {
          pacingStyle: "fast",
          averageShotSec: 2.5,
          hookPattern: "question",
          suggestedSceneCount: 5,
          notes: "Brisk.",
        };
      },
    },
    planner: {
      async plan() {
        return SAMPLE_DRAFT;
      },
    },
    imageGen: {
      async generateSceneImage() {
        return { assetId: "img-1", widthPx: 1920, heightPx: 1080 };
      },
    },
    voiceover: {
      async generateVoiceover() {
        return { assetId: "vo-1", durationFlicks: 705_600_000 * 3, mimeType: "audio/mpeg" };
      },
    },
    sql: ledger.sql,
  });

  registerDirectorJobRoutes(app, {
    jobsRepo: createMemoryJobsRepo(),
    sql: ledger.sql,
    defaultJobCredits: 5,
  });
  return { app, secCfg, clock, ledger, getLlmCalls: () => llmCalls };
}
