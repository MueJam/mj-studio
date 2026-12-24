import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { randomUuid, timingSafeEqualBytes, utf8Decode, utf8Encode } from "../auth/crypto";
import { createHostAllowlist, validateEgressUrl } from "../egress/url-policy";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

const [FLICKS_SEC, ASR_RATE, MIN_DB] = [705_600_000, 16_000, -120.0] as const;
const SHA256_RE = /^[0-9a-f]{64}$/;
const HMAC_RE = /^[0-9a-f]{64}$/i;
const HMAC_ALG = { name: "HMAC", hash: "SHA-256" } as const;

export const TRANSCRIPT_PUBLIC_ROUTES = [
  { method: "GET", path: "/api/transcript/webhook", kind: "webhook" },
  { method: "POST", path: "/api/transcript/webhook", kind: "webhook" },
] as const;

const s = (a: number, b: number) => z.string().min(a).max(b);
const f0 = z.number().finite().min(0);
const nn = z.number().int().nonnegative().safe();
const pos = z.number().int().positive().safe();
const u01 = z.number().finite().min(0).max(1);
const [Uuid, Sha] = [z.string().uuid(), z.string().regex(SHA256_RE)];
const Seg = z.string().regex(/^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/);
const Prov = z.enum(["local_parakeet", "assemblyai", "runpod", "kimi"]);
const WordZ = z
  .object({
    wordId: s(1, 128),
    text: s(1, 256),
    startFlicks: nn,
    endFlicks: pos,
    confidenceNorm: u01,
    speakerId: s(1, 64).optional(),
  })
  .refine((w) => w.startFlicks < w.endFlicks);
const SilZ = z
  .object({ startFlicks: nn, endFlicks: pos, peakDb: z.number().finite().min(MIN_DB).max(24) })
  .refine((x) => x.startFlicks < x.endFlicks);
const DocZ = z.object({
  schemaVersion: z.literal(1),
  assetSha256: Sha,
  modelId: Seg,
  modelVersion: Seg,
  sampleRateHz: z.literal(ASR_RATE),
  durationFlicks: nn,
  words: z.array(WordZ).max(200_000),
  silences: z.array(SilZ).max(50_000),
});
const CreateZ = z.strictObject({
  provider: Prov,
  projectId: Uuid.optional(),
  assetId: Uuid.optional(),
  assetSha256: Sha,
  audioUrl: z.string().url().max(2_048).optional(),
  language: z.string().trim().min(2).max(16).optional(),
  durationSec: z.number().finite().positive().max(86_400).optional(),
});
const HWordZ = z.object({
  text: s(1, 256),
  startSec: f0.optional(),
  endSec: f0.optional(),
  startMs: f0.optional(),
  endMs: f0.optional(),
  confidenceNorm: u01.optional(),
  speakerId: s(1, 64).optional(),
});
const HookZ = z.object({
  jobId: Uuid.optional(),
  provider: Prov,
  providerJobId: s(1, 128).optional(),
  status: z.enum(["completed", "failed"]),
  document: DocZ.optional(),
  words: z.array(HWordZ).max(200_000).optional(),
  durationSec: f0.optional(),
  modelId: Seg.optional(),
  modelVersion: Seg.optional(),
  errorMessage: z.string().max(1_024).optional(),
});

export type TranscriptProviderId = z.infer<typeof Prov>;
export type CloudTranscriptProviderId = Exclude<TranscriptProviderId, "local_parakeet">;
export type TranscriptJobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";
export type CanonicalAsrWord = z.infer<typeof WordZ>;
export type CanonicalAsrSilence = z.infer<typeof SilZ>;
export type CanonicalAsrTranscriptDocument = z.infer<typeof DocZ>;
export type TranscriptJobRecord = {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string | null;
  readonly assetId: string | null;
  readonly assetSha256: string;
  readonly provider: TranscriptProviderId;
  readonly providerJobId: string | null;
  readonly status: TranscriptJobStatus;
  readonly language: string | null;
  readonly creditsReserved: number;
  readonly resultDocument: CanonicalAsrTranscriptDocument | null;
  readonly errorMessage: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly completedAtMs: number | null;
};
export interface ITranscriptJobsRepository {
  listByOwner(o: string, lim: number, pid?: string): Promise<readonly TranscriptJobRecord[]>;
  findById(id: string): Promise<TranscriptJobRecord | null>;
  findByProviderJobId(p: TranscriptProviderId, pid: string): Promise<TranscriptJobRecord | null>;
  create(job: TranscriptJobRecord): Promise<TranscriptJobRecord>;
  markCompleted(id: string, doc: CanonicalAsrTranscriptDocument, ts: number): Promise<boolean>;
  markFailed(id: string, err: string, ts: number): Promise<boolean>;
  markCancelled(id: string, ownerId: string, ts: number): Promise<boolean>;
}
type CloudSubRes = {
  readonly providerJobId: string;
  readonly status: TranscriptJobStatus;
  readonly document?: CanonicalAsrTranscriptDocument;
};
export interface ITranscriptCloudClient {
  submitJob(
    req: Pick<CreateReq, "assetSha256" | "language"> & {
      readonly audioUrl: string;
      readonly webhookUrl?: string;
    },
  ): Promise<CloudSubRes>;
  cancelJob(providerJobId: string): Promise<void>;
}
export interface TranscriptRouteDeps {
  readonly jobsRepo: ITranscriptJobsRepository;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly webhookSecret: string;
  readonly cloudProviders?: Partial<Record<CloudTranscriptProviderId, ITranscriptCloudClient>>;
  readonly webhookUrl?: string;
  readonly nowFn?: () => number;
  readonly estimateCredits?: (provider: TranscriptProviderId, durationSec?: number) => number;
}

type Ctx = Context<EdgeEnv>;
type D = TranscriptRouteDeps;
type CreateReq = z.infer<typeof CreateZ>;
type HookReq = z.infer<typeof HookZ>;
const err = (st: number, c: string) => jsonError(st, c, c);
const ok = (st: number, b: unknown) => jsonResponse(st, b);
const settle = (d: D, u: string, id: string, a: "settle" | "release", n?: number) => {
  const args = { userId: u, jobId: `transcript:${id}`, action: a, actualCredits: n };
  return settleOrReleaseCredits(d.ledgerExecutor, args);
};

const isSafeHttps = (raw: string) => {
  try {
    validateEgressUrl(raw, createHostAllowlist([new URL(raw).hostname]));
    return true;
  } catch {
    return false;
  }
};

function toFlicks(sec?: number, ms?: number): number {
  const v = sec ?? ms ?? 0;
  const w = Math.trunc(v);
  const sc = sec !== undefined ? FLICKS_SEC : FLICKS_SEC / 1_000;
  return Math.max(0, Number(BigInt(w) * BigInt(sc) + BigInt(Math.round((v - w) * sc))));
}

function buildSilences(words: readonly CanonicalAsrWord[], dur: number): CanonicalAsrSilence[] {
  const out: CanonicalAsrSilence[] = [];
  const gap = FLICKS_SEC / 5;
  let cur = 0;
  for (const w of words) {
    if (w.startFlicks - cur >= gap)
      out.push({ startFlicks: cur, endFlicks: w.startFlicks, peakDb: MIN_DB });
    cur = w.endFlicks;
  }
  if (dur - cur >= gap) out.push({ startFlicks: cur, endFlicks: dur, peakDb: MIN_DB });
  return out;
}

function normalizeDoc(job: TranscriptJobRecord, p: HookReq): CanonicalAsrTranscriptDocument | null {
  if (p.document) return p.document;
  const words: CanonicalAsrWord[] = [];
  let floor = 0;
  for (const w of p.words ?? []) {
    const text = w.text.trim();
    if (!text) continue;
    const startFlicks = Math.max(floor, toFlicks(w.startSec, w.startMs));
    const endFlicks = Math.max(startFlicks + 1, toFlicks(w.endSec, w.endMs));
    const [wordId, confidenceNorm] = [`w_${words.length}`, w.confidenceNorm ?? 1];
    words.push({ wordId, text, startFlicks, endFlicks, confidenceNorm, speakerId: w.speakerId });
    floor = endFlicks;
  }
  const durationFlicks = Math.max(floor, p.durationSec !== undefined ? toFlicks(p.durationSec) : 0);
  const [modelId, modelVersion] = [p.modelId ?? `${job.provider}-stt`, p.modelVersion ?? "v1"];
  const silences = buildSilences(words, durationFlicks);
  const r = DocZ.safeParse({
    schemaVersion: 1,
    assetSha256: job.assetSha256,
    modelId,
    modelVersion,
    sampleRateHz: ASR_RATE,
    durationFlicks,
    words,
    silences,
  });
  return r.success ? r.data : null;
}

async function signHmac(secret: string, payload: string | Uint8Array): Promise<Uint8Array> {
  const raw = (typeof payload === "string" ? utf8Encode(payload) : payload) as BufferSource;
  const kb = utf8Encode(secret) as BufferSource;
  const k = await crypto.subtle.importKey("raw", kb, HMAC_ALG, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, raw));
}

/** Computes lowercase hex HMAC-SHA256 for transcript webhook signing and verification. */
export async function computeTranscriptWebhookHmacHex(secret: string, p: string | Uint8Array) {
  return [...(await signHmac(secret, p))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Verifies transcript webhook HMAC-SHA256 using constant-time `timingSafeEqualBytes`. */
export async function verifyTranscriptWebhookHmac(s: string, p: string | Uint8Array, sig?: string) {
  const hex = sig?.trim().replace(/^sha256=/i, "") ?? "";
  if (!s || !HMAC_RE.test(hex)) return false;
  const cand = Uint8Array.from({ length: 32 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
  return timingSafeEqualBytes(await signHmac(s, p), cand);
}

function parseBody<T>(bytes: Uint8Array, s: z.ZodType<T, z.ZodTypeDef, unknown>): T | Response {
  try {
    const p = s.safeParse(JSON.parse(utf8Decode(bytes)));
    return p.success ? p.data : err(400, "invalid_request");
  } catch {
    return err(400, "invalid_json");
  }
}

function parseCreate(c: Ctx, d: D): CreateReq | Response {
  if (!isJsonContentType(c.req.header("content-type"))) return err(415, "unsupported_media_type");
  const r = parseBody(getValidatedBodyBytes(c), CreateZ);
  if (r instanceof Response || r.provider === "local_parakeet") return r;
  if (!r.audioUrl || !isSafeHttps(r.audioUrl)) return err(400, "invalid_audio_url");
  return d.cloudProviders?.[r.provider] ? r : err(503, "provider_unavailable");
}

const defaultEst = (p: TranscriptProviderId, d?: number) =>
  p === "local_parakeet" ? 1 : Math.max(1, Math.ceil((d ?? 60) / 60));

const submitCloud = (d: D, r: CreateReq) => {
  if (r.provider === "local_parakeet" || !r.audioUrl) return undefined;
  const { audioUrl, assetSha256, language } = r;
  const sub = { audioUrl, assetSha256, language, webhookUrl: d.webhookUrl };
  return d.cloudProviders?.[r.provider]?.submitJob(sub);
};

function buildRecord(
  m: { id: string; ownerId: string; creditsReserved: number; now: number; r: CreateReq },
  sub?: CloudSubRes,
): TranscriptJobRecord {
  const { id, ownerId, creditsReserved, now, r } = m;
  const { projectId = null, assetId = null, assetSha256, provider, language = null } = r;
  const { providerJobId = null, document: resultDocument = null, status = "queued" } = sub ?? {};
  return {
    id,
    ownerId,
    projectId,
    assetId,
    assetSha256,
    provider,
    providerJobId,
    status,
    language,
    creditsReserved,
    resultDocument,
    errorMessage: null,
    createdAtMs: now,
    updatedAtMs: now,
    completedAtMs: status === "completed" ? now : null,
  };
}

async function handleCreate(c: Ctx, d: D): Promise<Response> {
  const ownerId = getOwnerId(c);
  const r = parseCreate(c, d);
  if (r instanceof Response) return r;
  const id = randomUuid();
  const creditsReserved = (d.estimateCredits ?? defaultEst)(r.provider, r.durationSec);
  const hold = { userId: ownerId, jobId: `transcript:${id}`, credits: creditsReserved };
  const held = await reserveCredits(d.ledgerExecutor, hold);
  if (!held.ok) return err(402, "insufficient_credits");
  try {
    const sub = await submitCloud(d, r);
    const now = (d.nowFn ?? Date.now)();
    const job = await d.jobsRepo.create(buildRecord({ id, ownerId, creditsReserved, now, r }, sub));
    let { availableAfter } = held;
    if (job.status === "completed")
      availableAfter = (await settle(d, ownerId, id, "settle", creditsReserved)).availableAfter;
    else if (job.status === "failed" || job.status === "cancelled")
      availableAfter = (await settle(d, ownerId, id, "release")).availableAfter;
    return ok(201, { job, creditsReserved, availableAfter });
  } catch {
    await settle(d, ownerId, id, "release").catch(() => {});
    return err(502, "transcript_submit_failed");
  }
}

async function loadOwned(c: Ctx, d: D): Promise<TranscriptJobRecord | Response> {
  const ownerId = getOwnerId(c);
  const id = c.req.param("jobId") ?? "";
  const job = isUuid(id) ? await d.jobsRepo.findById(id) : null;
  if (!job) return err(404, "not_found");
  return job.ownerId === ownerId ? job : err(403, "forbidden");
}

async function handleCancel(c: Ctx, d: D): Promise<Response> {
  const j = await loadOwned(c, d);
  if (j instanceof Response) return j;
  if (j.status === "completed" || j.status === "failed") return err(409, "job_already_terminal");
  if (j.status === "cancelled")
    return ok(200, { jobId: j.id, status: "cancelled", creditsReleased: false });
  if (j.provider !== "local_parakeet" && j.providerJobId)
    await d.cloudProviders?.[j.provider]?.cancelJob(j.providerJobId).catch(() => {});
  if (!(await d.jobsRepo.markCancelled(j.id, j.ownerId, (d.nowFn ?? Date.now)())))
    return err(409, "job_already_terminal");
  const { availableAfter } = await settle(d, j.ownerId, j.id, "release");
  return ok(200, { jobId: j.id, status: "cancelled", creditsReleased: true, availableAfter });
}

async function applyHook(d: D, job: TranscriptJobRecord, p: HookReq): Promise<Response> {
  const now = (d.nowFn ?? Date.now)();
  if (p.status === "failed") {
    const ch = await d.jobsRepo.markFailed(job.id, p.errorMessage ?? "Transcription failed.", now);
    if (ch) await settle(d, job.ownerId, job.id, "release");
    return ok(200, { received: true, status: "failed", creditsReleased: ch });
  }
  const doc = normalizeDoc(job, p);
  if (!doc) return err(400, "invalid_document");
  if (!(await d.jobsRepo.markCompleted(job.id, doc, now)))
    return ok(200, { received: true, idempotent: true, status: "completed" });
  await settle(d, job.ownerId, job.id, "settle", job.creditsReserved);
  return ok(200, { received: true, status: "completed", settled: true });
}

async function handleWebhookPost(c: Ctx, d: D): Promise<Response> {
  if (!isJsonContentType(c.req.header("content-type"))) return err(415, "unsupported_media_type");
  const bytes = getValidatedBodyBytes(c);
  const sig = c.req.header("x-transcript-signature") ?? c.req.header("x-webhook-signature");
  if (!(await verifyTranscriptWebhookHmac(d.webhookSecret, bytes, sig)))
    return err(401, "invalid_signature");
  const p = parseBody(bytes, HookZ);
  if (p instanceof Response) return p;
  const job = p.jobId
    ? await d.jobsRepo.findById(p.jobId)
    : p.providerJobId
      ? await d.jobsRepo.findByProviderJobId(p.provider, p.providerJobId)
      : null;
  if (!job) return err(404, "job_not_found");
  const done = job.status !== "queued" && job.status !== "processing";
  if (done) return ok(200, { received: true, idempotent: true, status: job.status });
  return applyHook(d, job, p);
}

/** Registers all 5 Studio `/api/transcript/*` endpoints + HMAC-verified webhook (`T-045`). */
export function registerTranscriptRoutes(app: Hono<EdgeEnv>, d: D): void {
  const owned = (fn: (j: TranscriptJobRecord) => Response) => async (c: Ctx) => {
    const j = await loadOwned(c, d);
    return j instanceof Response ? j : fn(j);
  };
  const statusOf = ({ resultDocument: _d, ...m }: TranscriptJobRecord) =>
    ok(200, { jobId: m.id, ...m });
  const resultOf = (j: TranscriptJobRecord) =>
    j.status === "completed" && j.resultDocument
      ? ok(200, { jobId: j.id, status: j.status, document: j.resultDocument })
      : err(409, "transcript_not_ready");
  app.get("/api/transcript", async (c) => {
    const pid = c.req.query("projectId");
    if (pid !== undefined && !isUuid(pid)) return err(400, "invalid_project_id");
    const lim = Math.min(100, Math.max(1, Math.trunc(Number(c.req.query("limit") ?? "50")) || 50));
    return ok(200, { jobs: await d.jobsRepo.listByOwner(getOwnerId(c), lim, pid) });
  });
  app.post("/api/transcript", (c) => handleCreate(c, d));
  app.get("/api/transcript/status/:jobId", owned(statusOf));
  app.get("/api/transcript/result/:jobId", owned(resultOf));
  app.post("/api/transcript/cancel/:jobId", (c) => handleCancel(c, d));
  app.get("/api/transcript/webhook", async (c) => {
    const ch = c.req.query("challenge") ?? "";
    const sig = c.req.header("x-transcript-signature") ?? c.req.query("signature");
    const valid = ch && (await verifyTranscriptWebhookHmac(d.webhookSecret, ch, sig));
    return valid ? ok(200, { ok: true, challenge: ch }) : err(401, "invalid_signature");
  });
  app.post("/api/transcript/webhook", (c) => handleWebhookPost(c, d));
}
