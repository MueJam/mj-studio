import type { ILedgerSqlExecutor } from "@muejam/db";
import { describe, expect, it, vi } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import type { IObjectStorageAdapter } from "../../src/routes/media/wasabi-adapter";
import {
  computeTranscriptWebhookHmacHex,
  type ITranscriptJobsRepository,
  registerTranscriptRoutes,
  TRANSCRIPT_PUBLIC_ROUTES,
  type TranscriptJobRecord,
} from "../../src/routes/transcript";
import {
  type EgyptianVoiceEntry,
  type IVoiceTtsClient,
  registerVoiceRoutes,
  type VoiceGenerationRecord,
} from "../../src/routes/voice";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const CURATOR = "33333333-3333-4333-8333-333333333333";
const [SHA256, SECRET] = ["b".repeat(64), "transcript_hmac_secret_test_value_123"];
const sigH = (s: string) => ({ "x-transcript-signature": s });
const put = <K, V>(m: Map<K, V>, k: K, v: V) => {
  m.set(k, v);
  return v;
};

function mockLedger(initial = 100) {
  let [avail, resv] = [initial, 0];
  const holds = new Map<string, number>();
  const calls: { fn: string; jobId: string }[] = [];
  const mk = (ok: boolean, reason: string) => ({
    ok,
    reason,
    ledger_id: ok ? "00000000-0000-4000-8000-000000000001" : null,
    available_after: String(avail),
    reserved_after: String(resv),
    idempotent_replay: false,
  });
  const isV = (c: unknown): c is { value: unknown } =>
    typeof c === "object" && c !== null && "value" in c;
  const executor: ILedgerSqlExecutor = {
    async query<T>(stmt: unknown): Promise<readonly T[]> {
      const ch = (stmt as { queryChunks?: unknown[] }).queryChunks ?? [];
      const text = ch.map((c) => (isV(c) ? String(c.value) : "")).join(" ");
      const params = ch.filter((c) => !isV(c));
      const jobId = String(params[1]);
      if (text.includes("reserve_credits")) {
        const amt = Number(params[2]);
        calls.push({ fn: "reserve", jobId });
        if (avail < amt) return [mk(false, "insufficient_credits") as T];
        [avail, resv] = [avail - amt, resv + amt];
        holds.set(jobId, amt);
        return [mk(true, "reserved") as T];
      }
      const act = String(params[2]);
      calls.push({ fn: act, jobId });
      const held = holds.get(jobId) ?? 0;
      holds.delete(jobId);
      resv = Math.max(0, resv - held);
      if (act === "release") avail += held;
      return [mk(true, act) as T];
    },
  };
  return { executor, calls, bal: () => [avail, resv] as const };
}

function mockStorage() {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  objects.set("previews/egyptian/eg_cairo_01.mp3", {
    bytes: new Uint8Array([255, 251]),
    contentType: "audio/mpeg",
  });
  const ps = (method: "PUT" | "GET") => async (p: { key: string; nowMs: number }) => ({
    url: `https://s3.eu-central-1.wasabisys.com/b/${p.key}`,
    method,
    expiresAtMs: p.nowMs + 3e5,
    requiredHeaders: {},
  });
  const adapter: IObjectStorageAdapter = {
    presignPut: ps("PUT"),
    presignGet: ps("GET"),
    headObject: async () => null,
    putObject: async (p) => void objects.set(p.key, { bytes: p.bytes, contentType: p.contentType }),
    getObject: async (k) => {
      const o = objects.get(k);
      return o
        ? { body: o.bytes, contentType: o.contentType, contentLength: o.bytes.byteLength }
        : null;
    },
    deleteObject: async (k) => void objects.delete(k),
  };
  return { adapter, objects };
}

function mockVoiceRepos() {
  const seed: EgyptianVoiceEntry = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    voiceId: "eg_cairo_01",
    provider: "elevenlabs",
    displayNameAr: "راوي القاهرة",
    displayNameEn: "Cairo Narrator",
    dialect: "egyptian_cairo",
    gender: "male",
    styleTags: ["warm"],
    previewR2Key: "previews/egyptian/eg_cairo_01.mp3",
    isActive: true,
    sortOrder: 1,
  };
  const cat = new Map([[seed.voiceId, seed]]);
  const gens = new Map<string, VoiceGenerationRecord>();
  return {
    catalogRepo: {
      listActive: async () => [...cat.values()].filter((v) => v.isActive),
      listAll: async () => [...cat.values()],
      findByVoiceId: async (id: string) => cat.get(id) ?? null,
      upsert: async (inp: Partial<EgyptianVoiceEntry> & { voiceId: string }) => {
        const cur = cat.get(inp.voiceId) ?? {
          ...seed,
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          voiceId: inp.voiceId,
          previewR2Key: null,
        };
        const clean = Object.fromEntries(Object.entries(inp).filter(([, v]) => v !== undefined));
        return put(cat, inp.voiceId, { ...cur, ...clean } as EgyptianVoiceEntry);
      },
    },
    generationsRepo: {
      insert: async (r: VoiceGenerationRecord) => put(gens, r.id, r),
      listByOwner: async (o: string, lim: number) =>
        [...gens.values()].filter((g) => g.ownerId === o).slice(0, lim),
      findById: async (id: string) => gens.get(id) ?? null,
      deleteByIdForOwner: async (id: string, o: string) =>
        gens.get(id)?.ownerId === o && gens.delete(id),
    },
  };
}

function mockTranscriptRepo(): ITranscriptJobsRepository {
  const jobs = new Map<string, TranscriptJobRecord>();
  const upd = (
    id: string,
    ok: (j: TranscriptJobRecord) => boolean,
    patch: Partial<TranscriptJobRecord>,
  ) => {
    const f = jobs.get(id);
    if (!f || !ok(f)) return false;
    jobs.set(id, { ...f, ...patch });
    return true;
  };
  const active = (f: TranscriptJobRecord) => f.status === "queued" || f.status === "processing";
  return {
    listByOwner: async (o, lim, pid) =>
      [...jobs.values()]
        .filter((j) => j.ownerId === o && (!pid || j.projectId === pid))
        .slice(0, lim),
    findById: async (id) => jobs.get(id) ?? null,
    findByProviderJobId: async (p, pid) =>
      [...jobs.values()].find((j) => j.provider === p && j.providerJobId === pid) ?? null,
    create: async (job) => put(jobs, job.id, job),
    markCompleted: async (id, resultDocument, ts) =>
      upd(id, (f) => f.status !== "completed" && f.status !== "cancelled", {
        status: "completed",
        resultDocument,
        updatedAtMs: ts,
        completedAtMs: ts,
      }),
    markFailed: async (id, errorMessage, ts) =>
      upd(id, (f) => f.status !== "completed" && f.status !== "failed", {
        status: "failed",
        errorMessage,
        updatedAtMs: ts,
      }),
    markCancelled: async (id, o, ts) =>
      upd(id, (f) => f.ownerId === o && active(f), { status: "cancelled", updatedAtMs: ts }),
  };
}

async function setupTestApp(extraPublicRoutes?: typeof TRANSCRIPT_PUBLIC_ROUTES) {
  const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const app = createEdgeSecurityApp({ config: secCfg, extraPublicRoutes, nowFn: clock.now });
  const tok = (sub: string) => createAccessCookieHeader(secCfg, { sub, nowMs: clock.now() });
  const [cA, cB, cC] = await Promise.all([tok(USER_A), tok(USER_B), tok(CURATOR)]);
  const go = (m: string, p: string, c?: string, body?: unknown, ex?: Record<string, string>) => {
    const headers: Record<string, string> = { origin: TEST_APP_ORIGIN, ...(ex ?? {}) };
    if (c) headers.cookie = c;
    const init: RequestInit = { method: m, headers };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    return Promise.resolve(app.fetch(new Request(`${TEST_APP_ORIGIN}${p}`, init)));
  };
  const js = async <T>(p: Promise<Response>) => (await (await p).json()) as T;
  const eq = async (
    m: string,
    p: string,
    code: number,
    c?: string,
    b?: unknown,
    ex?: Record<string, string>,
  ) => expect((await go(m, p, c, b, ex)).status).toBe(code);
  const len = async (p: string, c: string, k: "items" | "jobs") =>
    (await js<Record<string, unknown[]>>(go("GET", p, c)))[k]?.length;
  return { clock, app, cA, cB, cC, go, js, eq, len };
}

describe("Studio /api/voice/* endpoints (T-045)", () => {
  it("covers all 7 endpoints: Wasabi, reserve/settle/release, curator gate & owner scope", async () => {
    const { clock, app, cA, cB, cC, go, js, eq, len } = await setupTestApp();
    const ledger = mockLedger(20);
    const storage = mockStorage();
    const { catalogRepo, generationsRepo } = mockVoiceRepos();
    let failTts = false;
    const audio = (m: string, mimeType: "audio/mpeg" | "audio/wav" | "audio/ogg", t: string) => ({
      providerId: "elevenlabs",
      modelId: m,
      audioBytes: new Uint8Array([1, 2]),
      mimeType,
      sampleRateHz: 48_000,
      charactersProcessed: t.length,
      durationFlicks: 705_600_000,
    });
    const ttsProvider: IVoiceTtsClient = {
      providerId: "elevenlabs",
      synthesize: async (r) => {
        if (failTts) throw new Error("down");
        return audio(r.modelId, r.outputMimeType, r.text);
      },
      listVoices: async () => [
        {
          voiceId: "el_ext",
          name: "Ext",
          previewUrl: "https://storage.googleapis.com/e/p.mp3",
          labels: { lang: "en" },
        },
      ],
      auditionVoice: async (r) => audio("tts-test", "audio/mpeg", r.text ?? "t"),
    };
    registerVoiceRoutes(app, {
      catalogRepo,
      generationsRepo,
      ttsProvider,
      storage: storage.adapter,
      ledgerExecutor: ledger.executor,
      isCuratorOrAdmin: async (u) => u === CURATOR,
      nowFn: clock.now,
    });
    const V = "/api/voice";

    const lib = await js<{ voices: { voiceId: string }[] }>(go("GET", `${V}/library`, cA));
    expect(lib.voices.map((v) => v.voiceId)).toEqual(["eg_cairo_01", "el_ext"]);
    await eq("GET", `${V}/preview?voiceId=http://169.254.169.254/m`, 400, cA);
    const prev = await js(go("GET", `${V}/preview?voiceId=eg_cairo_01`, cA));
    expect(prev).toMatchObject({
      voiceId: "eg_cairo_01",
      previewUrl: expect.stringContaining("eg_cairo_01.mp3"),
    });
    const genRes = await go("POST", `${V}/generate`, cA, { voiceId: "eg_cairo_01", text: "مرحبا" });
    expect(genRes.status).toBe(201);
    const gen = (await genRes.json()) as { generation: { id: string; r2Key: string } };
    expect([storage.objects.has(gen.generation.r2Key), ...ledger.bal()]).toEqual([true, 19, 0]);
    failTts = true;
    await eq("POST", `${V}/generate`, 502, cA, { voiceId: "eg_cairo_01", text: "x" });
    expect(ledger.bal()).toEqual([19, 0]);
    failTts = false;

    expect([
      await len(`${V}/history`, cA, "items"),
      await len(`${V}/history`, cB, "items"),
    ]).toEqual([1, 0]);
    await eq("DELETE", `${V}/history?id=${gen.generation.id}`, 403, cB);
    await eq("DELETE", `${V}/history?id=${gen.generation.id}`, 200, cA);

    await eq("GET", `${V}/egyptian-catalog`, 200, cA);
    const patch = {
      voiceId: "eg_alex",
      displayNameAr: "صوت",
      displayNameEn: "Alex",
      gender: "female",
      isActive: false,
      previewR2Key: "previews/egyptian/eg_cairo_01.mp3",
    };
    await eq("PATCH", `${V}/egyptian-catalog`, 403, cA, patch);
    await eq("PATCH", `${V}/egyptian-catalog`, 200, cC, patch);
    await eq("GET", `${V}/preview?voiceId=eg:bad`, 400, cA);
    await eq("GET", `${V}/preview?voiceId=eg_alex`, 404, cA);
    await eq("GET", `${V}/preview?voiceId=eg_alex`, 200, cC);
    const aud = await js(
      go("POST", `${V}/egyptian-catalog/audition`, cA, {
        voiceId: "eg_cairo_01",
        sampleText: "تجربة",
      }),
    );
    expect(aud).toMatchObject({ voiceId: "eg_cairo_01", mimeType: "audio/mpeg" });
  });
});

describe("Studio /api/transcript/* endpoints & HMAC webhook (T-045)", () => {
  it("covers all 5 endpoints: reserve/settle/release, cross-tenant 403 & HMAC webhook", async () => {
    const { clock, app, cA, cB, go, js, eq, len } = await setupTestApp(TRANSCRIPT_PUBLIC_ROUTES);
    const ledger = mockLedger(50);
    const aai = {
      submitJob: vi.fn(async () => ({ providerJobId: "aai_900", status: "queued" as const })),
      cancelJob: vi.fn(async () => {}),
    };
    const jobsRepo = mockTranscriptRepo();
    registerTranscriptRoutes(app, {
      jobsRepo,
      ledgerExecutor: ledger.executor,
      webhookSecret: SECRET,
      cloudProviders: { assemblyai: aai },
      nowFn: clock.now,
    });
    const T = "/api/transcript";

    for (const h of ["evil.localhost", "host.home.arpa", "media.example.com:8443"])
      await eq("POST", T, 400, cA, {
        provider: "assemblyai",
        assetSha256: SHA256,
        audioUrl: `https://${h}/a.wav`,
      });

    const req = {
      provider: "assemblyai",
      assetSha256: SHA256,
      audioUrl: "https://media.example.com/a.wav",
      durationSec: 120,
    };
    aai.submitJob.mockResolvedValueOnce({ providerJobId: "aai_fail", status: "failed" as never });
    await eq("POST", T, 201, cA, req);
    expect(ledger.bal()).toEqual([50, 0]);
    const created = await js<{ job: { id: string }; creditsReserved: number }>(
      go("POST", T, cA, req),
    );
    expect([created.creditsReserved, ...ledger.bal()]).toEqual([2, 48, 2]);
    expect([await len(T, cA, "jobs"), await len(T, cB, "jobs")]).toEqual([2, 0]);
    await eq("GET", `${T}/status/${created.job.id}`, 200, cA);
    await eq("GET", `${T}/status/${created.job.id}`, 403, cB);

    const bad = sigH("0".repeat(64));
    await eq("GET", `${T}/webhook?challenge=ping`, 401, undefined, undefined, bad);
    const chSig = sigH(await computeTranscriptWebhookHmacHex(SECRET, "ping"));
    await eq("GET", `${T}/webhook?challenge=ping`, 200, undefined, undefined, chSig);

    const words = [
      { text: "   ", startMs: 0, endMs: 10 },
      { text: "أهلاً", startMs: 0, endMs: 500 },
      { text: "بكم", startMs: 1_000, endMs: 1_600 },
    ];
    const body = JSON.stringify({
      provider: "assemblyai",
      providerJobId: "aai_900",
      status: "completed",
      durationSec: 2,
      words,
    });
    await eq("POST", `${T}/webhook`, 401, undefined, body, bad);
    const sig = await computeTranscriptWebhookHmacHex(SECRET, body);
    await eq("POST", `${T}/webhook`, 200, undefined, body, sigH(`sha256=${sig}`));
    expect(ledger.bal()).toEqual([48, 0]);

    const countFn = (fn: string) => ledger.calls.filter((c) => c.fn === fn).length;
    const settles = countFn("settle");
    expect(await js(go("POST", `${T}/webhook`, undefined, body, sigH(sig)))).toMatchObject({
      idempotent: true,
    });
    expect(countFn("settle")).toBe(settles);

    await eq("GET", `${T}/result/${created.job.id}`, 403, cB);
    expect(await js(go("GET", `${T}/result/${created.job.id}`, cA))).toMatchObject({
      document: { schemaVersion: 1, sampleRateHz: 16_000 },
    });

    const loc = await js<{ job: { id: string } }>(
      go("POST", T, cA, { provider: "local_parakeet", assetSha256: SHA256, durationSec: 60 }),
    );
    expect(ledger.bal()).toEqual([47, 1]);
    await eq("POST", `${T}/cancel/${loc.job.id}`, 403, cB);
    const origMark = jobsRepo.markCancelled;
    jobsRepo.markCancelled = async () => false;
    const relBefore = countFn("release");
    await eq("POST", `${T}/cancel/${loc.job.id}`, 409, cA);
    expect(countFn("release")).toBe(relBefore);
    jobsRepo.markCancelled = origMark;
    await eq("POST", `${T}/cancel/${loc.job.id}`, 200, cA);
    expect(ledger.bal()).toEqual([48, 0]);
  });
});
