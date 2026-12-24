import type { ILedgerSqlExecutor } from "@muejam/db";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { registerAuditThumbnailRoutes } from "../../src/routes/ai/audit-thumbnail";
import { registerCaptionsMotionRoutes } from "../../src/routes/ai/captions-motion";
import { registerAiCompatRoutes } from "../../src/routes/ai/compat";
import { registerEditingAssetsRoutes } from "../../src/routes/ai/editing-assets";
import {
  type EditingSuggestionRecord,
  type IEditingSuggestionRepo,
  registerEditingPlanRoutes,
} from "../../src/routes/ai/editing-plan";
import { registerEditingTextRoutes } from "../../src/routes/ai/editing-text";
import { createTestClock, createTestEnv, TEST_APP_ORIGIN } from "../security/helpers";

export const OWNER_A = "11111111-1111-4111-8111-111111111111";
export const OWNER_B = "22222222-2222-4222-8222-222222222222";
export const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
export const OTHER_PROJECT_ID = "44444444-4444-4444-8444-444444444444";

export function postJson(path: string, body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = {
    origin: TEST_APP_ORIGIN,
    "content-type": "application/json",
  };
  if (cookie !== undefined) headers.cookie = cookie;
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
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
  const row = (ok: boolean, reason: string, id: string | null) => ({
    ok,
    reason,
    ledger_id: id,
    available_after: available,
    reserved_after: reserved,
    idempotent_replay: false,
  });
  const handleReserve = (key: string, amount: number) => {
    if (holds.has(key)) return row(true, "idempotent_replay", "led-r");
    if (available < amount) return row(false, "insufficient_credits", null);
    available -= amount;
    reserved += amount;
    holds.set(key, { amount, status: "held" });
    return row(true, "reserved", "led-1");
  };
  const handleFinalize = (key: string, action: string) => {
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
  return {
    sql,
    holds,
    getAvailable: () => available,
    getReserved: () => reserved,
  };
}

export interface HarnessOptions {
  readonly failPlanner?: boolean;
  readonly failPersist?: boolean;
  readonly failProvider?: boolean;
  readonly failRepairCompile?: boolean;
  readonly denyProject?: boolean;
  readonly initialCredits?: number;
}

export function createAiEditingHarness(opts: HarnessOptions = {}) {
  const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
  const ledger = createFakeLedger(opts.initialCredits ?? 100);
  const suggestions = new Map<string, EditingSuggestionRecord>();
  const ingestCalls: Array<{ sourceUrl: string; redirectPolicy: string; kind: string }> = [];
  const previewCalls: Array<{ sourceUrl: string; redirectPolicy: string }> = [];
  let seq = 0;

  const suggestionsRepo: IEditingSuggestionRepo = {
    async create(input) {
      if (opts.failPersist) throw new Error("db_down");
      const id = `55555555-5555-4555-8555-${String(++seq).padStart(12, "0")}`;
      const rec: EditingSuggestionRecord = {
        id,
        ...input,
        status: "proposed",
        createdAtMs: clock.now(),
        updatedAtMs: clock.now(),
      };
      suggestions.set(id, rec);
      return rec;
    },
    async findByIdForOwner(ownerId, id) {
      const rec = suggestions.get(id);
      return rec !== undefined && rec.ownerId === ownerId ? rec : null;
    },
    async updateStatusForOwner(ownerId, id, status) {
      const rec = suggestions.get(id);
      if (rec === undefined || rec.ownerId !== ownerId) return null;
      const next: EditingSuggestionRecord = { ...rec, status, updatedAtMs: clock.now() };
      suggestions.set(id, next);
      return next;
    },
  };

  const maybeFail = () => {
    if (opts.failProvider) throw new Error("provider_down");
  };

  registerEditingPlanRoutes(app, {
    sql: ledger.sql,
    suggestionsRepo,
    ...(opts.denyProject ? { projectExistsForOwner: async () => false } : {}),
    planner: {
      async analyzePlan() {
        if (opts.failPlanner) throw new Error("planner_down");
        return {
          summary: "Trim intro silence",
          suggestions: [
            {
              title: "Trim intro",
              reason: "Tighter hook",
              ops: [
                { kind: "trim_clip", clipId: "c1", startMs: 0, durationMs: 2_000, sourceInMs: 500 },
              ],
              inverseOps: [
                { kind: "trim_clip", clipId: "c1", startMs: 0, durationMs: 2_500, sourceInMs: 0 },
              ],
            },
          ],
        };
      },
      async reviewRenderedVideo() {
        maybeFail();
        return {
          score: 88,
          issues: [{ id: "iss-1", severity: "medium", timeMs: 1_000, message: "Long pause" }],
        };
      },
      async planRepair() {
        maybeFail();
        return {
          summary: "Remove pause",
          ops: [
            {
              kind: "move_clip",
              clipId: opts.failRepairCompile ? "" : "c2",
              targetTrackId: "t1",
              startMs: 1_000,
            },
          ],
        };
      },
    },
  });

  registerEditingAssetsRoutes(app, {
    sql: ledger.sql,
    stock: {
      async searchAssets() {
        maybeFail();
        return [
          {
            id: "ok-1",
            provider: "pexels",
            kind: "video",
            previewUrl: "https://images.pexels.com/preview.jpg",
            mediaUrl: "https://videos.pexels.com/clip.mp4",
            tags: ["city"],
          },
          {
            id: "bad-1",
            provider: "unknown",
            kind: "video",
            previewUrl: "http://127.0.0.1/evil.jpg",
            mediaUrl: "https://evil.example/video.mp4",
            tags: [],
          },
        ];
      },
      async searchCandidates({ slots }) {
        maybeFail();
        const out: Record<
          string,
          readonly {
            id: string;
            provider: string;
            kind: "video";
            previewUrl: string;
            mediaUrl: string;
            tags: readonly string[];
          }[]
        > = {};
        for (const s of slots) {
          out[s.slotId] = [
            {
              id: `c-${s.slotId}`,
              provider: "pexels",
              kind: "video",
              previewUrl: "https://images.pexels.com/p.jpg",
              mediaUrl: "https://videos.pexels.com/v.mp4",
              tags: [],
            },
          ];
        }
        return out;
      },
      async searchSfx() {
        maybeFail();
        return [
          {
            id: "sfx-1",
            provider: "pixabay",
            kind: "sfx",
            previewUrl: "https://cdn.pixabay.com/sfx.mp3",
            mediaUrl: "https://cdn.pixabay.com/sfx.mp3",
            tags: ["whoosh"],
          },
        ];
      },
    },
    wasabiIngest: {
      async ingestFromUrl(input) {
        ingestCalls.push({
          sourceUrl: input.sourceUrl,
          redirectPolicy: input.redirectPolicy,
          kind: input.kind,
        });
        return {
          assetId: "asset-ingested-1",
          storageKey: `${input.ownerId}/ingested.bin`,
          mimeType: input.kind === "sfx" ? "audio/mpeg" : "video/mp4",
          sizeBytes: 12_345,
        };
      },
    },
    imageGen: {
      async generateImage(input) {
        maybeFail();
        return {
          assetId: "img-gen-1",
          widthPx: input.widthPx,
          heightPx: input.heightPx,
          mimeType: "image/png",
        };
      },
    },
    sfxPreview: {
      async previewSfx({ sourceUrl, maxDurationMs, redirectPolicy }) {
        previewCalls.push({ sourceUrl, redirectPolicy });
        return { previewUrl: sourceUrl, durationMs: maxDurationMs, mimeType: "audio/mpeg" };
      },
    },
  });

  registerEditingTextRoutes(app, {
    sql: ledger.sql,
    textPort: {
      async editText({ text }) {
        maybeFail();
        return { text: `${text} (edited)`, summary: "Polished phrasing" };
      },
      async correctTranscript({ segments }) {
        maybeFail();
        return {
          segments: segments.map((s) => ({ ...s, text: `${s.text}.`, changed: true })),
        };
      },
      async suggestEdits() {
        maybeFail();
        return {
          suggestions: [
            {
              id: "sg-1",
              title: "Cut filler",
              description: "Remove pause",
              startMs: 1_000,
              durationMs: 500,
            },
          ],
        };
      },
      async suggestTitles({ count }) {
        maybeFail();
        return { titles: Array.from({ length: count }, (_, i) => `Title ${i + 1}`) };
      },
    },
  });

  registerCaptionsMotionRoutes(app, {
    sql: ledger.sql,
    port: {
      async planCaptionDesign() {
        maybeFail();
        return { templateId: "bold-pop", direction: "rtl", reason: "High contrast for shorts" };
      },
      async generateMotionGraphic({ startMs, durationMs }) {
        maybeFail();
        return {
          title: "Lower third",
          summary: "Animated speaker name",
          templateKey: "lower-third",
          props: { startMs, durationMs },
        };
      },
    },
  });

  registerAuditThumbnailRoutes(app, {
    sql: ledger.sql,
    feedbackRepo: {
      async record(input) {
        return {
          id: "fb-1",
          ...input,
          createdAtMs: clock.now(),
        };
      },
    },
    port: {
      async analyzeTranscript() {
        maybeFail();
        return {
          hookScore: 84,
          pacingScore: 79,
          highlights: ["Strong intro"],
          recommendations: ["Faster CTA"],
        };
      },
      async contentAudit() {
        maybeFail();
        return {
          auditId: "aud-1",
          overallScore: 86,
          findings: [{ category: "pacing", severity: "low", message: "Good rhythm" }],
        };
      },
      async rewriteScript({ script }) {
        maybeFail();
        return { rewrittenScript: `${script}\nCTA.`, changesSummary: "Added CTA" };
      },
      async generateThumbnailBrief() {
        maybeFail();
        return {
          headline: "Watch this",
          visualConcept: "High contrast portrait",
          colorPaletteHex: ["#0F172A", "#FACC15"],
          imagePrompt: "Studio portrait with warm rim light",
        };
      },
    },
  });

  registerAiCompatRoutes(app, {
    sql: ledger.sql,
    port: {
      async chat() {
        maybeFail();
        return { content: "ok", usageTokens: 42 };
      },
      async demo({ prompt }) {
        maybeFail();
        return { reply: `demo:${prompt}`, demo: true };
      },
    },
  });

  return { app, secCfg, clock, ledger, ingestCalls, previewCalls };
}
