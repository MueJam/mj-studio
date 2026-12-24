import { msToFlicks, nonNegativeFlicks, secondsToFlicks } from "@muejam/sdk";
import { z } from "zod";
import {
  ASR_SAMPLE_RATE_HZ,
  type AsrTranscriptDocument,
  AsrTranscriptDocumentSchema,
  brandTranscriptDocument,
  DEFAULT_SILENCE_MIN_DURATION_MS,
  MAX_ASR_WORDS,
  MAX_SILENCE_PEAK_DB,
  MAX_SILENCE_SPANS,
  MAX_WORD_TEXT_CHARS,
  MIN_SILENCE_PEAK_DB,
  SHA256_HEX_RE,
} from "../asr/types";
import { wrapRedirectErrorFetch } from "./elevenlabs-tts";
import { ProviderError, redactSecrets } from "./errors";
import {
  type BaseHttpAdapterConfig,
  DEFAULT_RETRY_POLICY,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { executeWithRetry, readBoundedJson, validateProviderUrl } from "./resilience";
import { parseWithProviderError, SafeIdentifierSchema } from "./schemas";
import { MAX_PROVIDER_JSON_BYTES, type ProviderCallOptions } from "./types";

export type CloudSttProviderId = "assemblyai" | "runpod" | "kimi";
export type CloudSttJobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";

export const CLOUD_STT_DEFAULT_BASE_URLS: Readonly<Record<CloudSttProviderId, string>> = {
  assemblyai: "https://api.assemblyai.com/v2",
  runpod: "https://api.runpod.ai/v2",
  kimi: "https://api.moonshot.ai/v1",
};
export const CLOUD_STT_ALLOWED_HOSTS: Readonly<Record<CloudSttProviderId, ReadonlySet<string>>> = {
  assemblyai: new Set(["api.assemblyai.com", "api.eu.assemblyai.com"]),
  runpod: new Set(["api.runpod.ai"]),
  kimi: new Set(["api.moonshot.ai", "api.moonshot.cn"]),
};

const MAX_STT_JSON_BYTES = MAX_PROVIDER_JSON_BYTES * 8;

type Span = {
  readonly startSec?: number;
  readonly endSec?: number;
  readonly startMs?: number;
  readonly endMs?: number;
};
export type CloudSttRawWord = Span & {
  readonly text: string;
  readonly confidenceNorm?: number;
  readonly speakerId?: string;
};
export type CloudSttRawSilence = Span & { readonly peakDb?: number };
export type NormalizeCloudWordsParams = {
  readonly assetSha256: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly words: readonly CloudSttRawWord[];
  readonly silences?: readonly CloudSttRawSilence[];
  readonly durationSec?: number;
  readonly durationMs?: number;
  readonly minSilenceGapMs?: number;
};
export type CloudSttSubmitResponse = {
  readonly provider: CloudSttProviderId;
  readonly providerJobId: string;
  readonly status: CloudSttJobStatus;
  readonly document?: AsrTranscriptDocument;
};
export type CloudSttStatusResponse = CloudSttSubmitResponse & { readonly errorMessage?: string };
export interface ICloudSttProvider {
  readonly providerId: CloudSttProviderId;
  submitJob(r: CloudSttSubmitRequest, o?: ProviderCallOptions): Promise<CloudSttSubmitResponse>;
  getJobStatus(id: string, sha: string, o?: ProviderCallOptions): Promise<CloudSttStatusResponse>;
  cancelJob(id: string, o?: ProviderCallOptions): Promise<void>;
}
export type CloudSttAdapterConfig = Omit<BaseHttpAdapterConfig, "providerId" | "baseUrl"> & {
  readonly provider: CloudSttProviderId;
  readonly baseUrl?: string;
  readonly endpointId?: string;
  readonly defaultModelId?: string;
  readonly defaultModelVersion?: string;
};
type SubCfg = Omit<CloudSttAdapterConfig, "provider">;

const Fin0 = z.number().finite().min(0);
const SubmitZ = z.object({
  audioUrl: z.string().url().max(2_048),
  assetSha256: z.string().regex(SHA256_HEX_RE),
  language: z.string().min(2).max(16).optional(),
  webhookUrl: z.string().url().max(2_048).optional(),
  modelId: z.string().min(1).max(128).optional(),
  endpointId: SafeIdentifierSchema.optional(),
});
export type CloudSttSubmitRequest = z.infer<typeof SubmitZ>;
const WireWordZ = z.object({
  text: z.string().optional(),
  word: z.string().optional(),
  start: Fin0,
  end: Fin0,
  confidence: z.number().finite().optional(),
  probability: z.number().finite().optional(),
  speaker: z.string().nullish(),
});
const WireResZ = z.object({
  id: z.string().min(1).max(128).optional(),
  status: z.string().optional(),
  audio_duration: Fin0.nullish(),
  duration: Fin0.optional(),
  words: z.array(WireWordZ).nullish(),
  output: z
    .object({ duration_sec: Fin0.optional(), words: z.array(WireWordZ).optional() })
    .nullish(),
  error: z.string().nullish(),
});
type Ctx = {
  root: string;
  pid: CloudSttProviderId;
  modelId: string;
  modelVersion: string;
  endpointId: string;
  secrets: readonly string[];
};
type PCode = "invalid_request" | "schema_validation_failed";

const pz = <T>(s: z.ZodType<T>, v: unknown, p: string, c: PCode = "invalid_request") =>
  parseWithProviderError(s, v, c, p, p);

const toFlicks = (sec?: number, ms?: number): number =>
  sec !== undefined && Number.isFinite(sec)
    ? Math.max(0, Number(secondsToFlicks(sec)))
    : ms !== undefined && Number.isFinite(ms)
      ? Math.max(0, Number(msToFlicks(ms)))
      : 0;

const clampDb = (v?: number) =>
  v === undefined || !Number.isFinite(v)
    ? MIN_SILENCE_PEAK_DB
    : Math.min(MAX_SILENCE_PEAK_DB, Math.max(MIN_SILENCE_PEAK_DB, v));

function normWords(raw: readonly CloudSttRawWord[]) {
  const out: Array<AsrTranscriptDocument["words"][number]> = [];
  let floor = 0;
  for (const r of raw.slice(0, MAX_ASR_WORDS)) {
    const text = r.text.trim().slice(0, MAX_WORD_TEXT_CHARS);
    if (!text) continue;
    const startFlicks = nonNegativeFlicks(Math.max(floor, toFlicks(r.startSec, r.startMs)));
    const endFlicks = nonNegativeFlicks(Math.max(startFlicks + 1, toFlicks(r.endSec, r.endMs)));
    const c =
      r.confidenceNorm !== undefined && Number.isFinite(r.confidenceNorm)
        ? Math.min(1, Math.max(0, r.confidenceNorm))
        : 1;
    out.push({
      wordId: `w_${out.length}`,
      text,
      startFlicks,
      endFlicks,
      confidenceNorm: c,
      speakerId: r.speakerId?.trim().slice(0, 64) || undefined,
    });
    floor = endFlicks;
  }
  return out;
}

const mkSpan = (a: number, b: number, peakDb = MIN_SILENCE_PEAK_DB) => ({
  startFlicks: nonNegativeFlicks(a),
  endFlicks: nonNegativeFlicks(b),
  peakDb,
});

function normExplicitSilences(raw: readonly CloudSttRawSilence[], dur: number) {
  const spans: Array<AsrTranscriptDocument["silences"][number]> = [];
  let cur = 0;
  for (const s of raw.slice(0, MAX_SILENCE_SPANS)) {
    const sf = Math.max(cur, toFlicks(s.startSec, s.startMs));
    const ef = Math.min(dur, Math.max(sf, toFlicks(s.endSec, s.endMs)));
    if (ef > sf) {
      spans.push(mkSpan(sf, ef, clampDb(s.peakDb)));
      cur = ef;
    }
  }
  return spans;
}

function deriveSilences(words: AsrTranscriptDocument["words"], dur: number, gap: number) {
  const spans: Array<AsrTranscriptDocument["silences"][number]> = [];
  let cur = 0;
  for (const w of words) {
    if (spans.length >= MAX_SILENCE_SPANS) break;
    if (w.startFlicks - cur >= gap) spans.push(mkSpan(cur, w.startFlicks));
    cur = w.endFlicks;
  }
  if (spans.length < MAX_SILENCE_SPANS && dur - cur >= gap) spans.push(mkSpan(cur, dur));
  return spans;
}

/** Normalizes cloud STT words into the canonical Worker 7 `AsrTranscriptDocument` (`T-019`). */
export function normalizeCloudWordsToAsrDocument(
  p: NormalizeCloudWordsParams,
): AsrTranscriptDocument {
  const words = normWords(p.words);
  const dur = Math.max(
    words[words.length - 1]?.endFlicks ?? 0,
    toFlicks(p.durationSec, p.durationMs),
  );
  const gap = Math.max(1, Number(msToFlicks(p.minSilenceGapMs ?? DEFAULT_SILENCE_MIN_DURATION_MS)));
  const silences = p.silences
    ? normExplicitSilences(p.silences, dur)
    : deriveSilences(words, dur, gap);
  const doc = {
    schemaVersion: 1,
    assetSha256: p.assetSha256,
    modelId: p.modelId,
    modelVersion: p.modelVersion,
    sampleRateHz: ASR_SAMPLE_RATE_HZ,
    durationFlicks: nonNegativeFlicks(dur),
    words,
    silences,
  };
  return brandTranscriptDocument(
    pz(AsrTranscriptDocumentSchema, doc, "cloud-stt", "schema_validation_failed"),
  );
}

function mapStatus(raw: string): CloudSttJobStatus {
  const s = raw.trim().toLowerCase();
  if (s === "queued" || s === "in_queue") return "queued";
  if (s === "processing" || s === "in_progress" || s === "running") return "processing";
  if (s === "completed" || s === "succeeded") return "completed";
  return s === "cancelled" || s === "canceled" ? "cancelled" : "failed";
}

function toRawWord(w: z.infer<typeof WireWordZ>, isMs: boolean): CloudSttRawWord {
  const span = isMs ? { startMs: w.start, endMs: w.end } : { startSec: w.start, endSec: w.end };
  return {
    text: w.text ?? w.word ?? "",
    ...span,
    confidenceNorm: w.confidence ?? w.probability,
    speakerId: w.speaker || undefined,
  };
}

function buildSubmit(c: Ctx, r: CloudSttSubmitRequest): { url: string; body: unknown } {
  if (c.pid === "assemblyai")
    return {
      url: `${c.root}/transcript`,
      body: { audio_url: r.audioUrl, language_code: r.language, webhook_url: r.webhookUrl },
    };
  if (c.pid === "runpod") {
    const ep = pz(SafeIdentifierSchema, r.endpointId ?? c.endpointId, c.pid);
    return {
      url: `${c.root}/${encodeURIComponent(ep)}/run`,
      body: {
        input: { audio_url: r.audioUrl, model: r.modelId ?? c.modelId, language: r.language },
        webhook: r.webhookUrl,
      },
    };
  }
  return {
    url: `${c.root}/audio/transcriptions`,
    body: {
      audio_url: r.audioUrl,
      model: r.modelId ?? c.modelId,
      response_format: "verbose_json",
      timestamp_granularities: ["word"],
      language: r.language,
      webhook_url: r.webhookUrl,
    },
  };
}

function jobUrl(c: Ctx, id: string, act: "status" | "cancel"): string {
  const enc = encodeURIComponent(id);
  if (c.pid === "assemblyai") return `${c.root}/transcript/${enc}`;
  if (c.pid === "runpod") return `${c.root}/${encodeURIComponent(c.endpointId)}/${act}/${enc}`;
  return act === "status"
    ? `${c.root}/audio/transcriptions/${enc}`
    : `${c.root}/audio/transcriptions/${enc}/cancel`;
}

function extractWire(pid: CloudSttProviderId, p: z.infer<typeof WireResZ>) {
  if (pid === "runpod") return { words: p.output?.words ?? [], dur: p.output?.duration_sec };
  if (pid === "assemblyai") return { words: p.words ?? [], dur: p.audio_duration ?? undefined };
  return { words: p.words ?? [], dur: p.duration };
}

function parseWire(c: Ctx, raw: unknown, fid: string | undefined, sha: string, allowDoc: boolean) {
  const p = pz(WireResZ, raw, c.pid, "schema_validation_failed");
  const providerJobId = p.id ?? fid;
  if (!providerJobId) {
    throw new ProviderError({
      code: "schema_validation_failed",
      providerId: c.pid,
      retryable: false,
      message: "Missing provider job id.",
    });
  }
  const { words, dur } = extractWire(c.pid, p);
  const status = mapStatus(p.status ?? (words.length ? "completed" : "processing"));
  const { modelId, modelVersion } = c;
  const document =
    allowDoc && status === "completed"
      ? normalizeCloudWordsToAsrDocument({
          assetSha256: sha,
          modelId,
          modelVersion,
          words: words.map((w) => toRawWord(w, c.pid === "assemblyai")),
          durationSec: dur,
        })
      : undefined;
  const errorMessage = p.error ? redactSecrets(p.error, c.secrets) : undefined;
  return { provider: c.pid, providerJobId, status, document, errorMessage };
}

/** Creates a hardened Web-standard Cloud STT adapter for `"assemblyai" | "runpod" | "kimi"`. */
export function createCloudSttAdapter(cfg: CloudSttAdapterConfig): ICloudSttProvider {
  const pid = cfg.provider;
  const base = validateProviderUrl(
    cfg.baseUrl ?? CLOUD_STT_DEFAULT_BASE_URLS[pid],
    pid,
    cfg.allowedHosts ?? CLOUD_STT_ALLOWED_HOSTS[pid],
  );
  const ctx: Ctx = {
    root: `${base.origin}${base.pathname.replace(/\/+$/, "")}`,
    pid,
    modelId: cfg.defaultModelId ?? `${pid}-stt`,
    modelVersion: cfg.defaultModelVersion ?? "v1",
    endpointId: pz(SafeIdentifierSchema, cfg.endpointId ?? "default", pid),
    secrets: [cfg.apiKey],
  };
  const auth = pid === "assemblyai" ? cfg.apiKey : `Bearer ${cfg.apiKey}`;
  const retryPolicy = cfg.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const fetchFn = wrapRedirectErrorFetch(pid, cfg.fetchFn);

  const run = (
    url: string,
    method: string,
    body?: unknown,
    o?: ProviderCallOptions,
    retryMode: "idempotent" | "submit_without_key" = "idempotent",
  ) => {
    const headers: Record<string, string> = { accept: "application/json", authorization: auth };
    if (body !== undefined) headers["content-type"] = "application/json";
    const init: RequestInit =
      body !== undefined ? { method, headers, body: JSON.stringify(body) } : { method, headers };
    const timeoutMs = resolveTimeoutMs(o, cfg.timeoutMs);
    const { secrets } = ctx;
    const { nowFn, sleepFn, randomFn } = cfg;
    const callerSignal = o?.signal;
    const p = { providerId: pid, url, init, fetchFn, callerSignal, timeoutMs, secrets, nowFn };
    const r = { retryPolicy, retryMode, callerSignal, sleepFn, randomFn };
    const fn = () =>
      performHardenedFetch(p, (res) => readBoundedJson(res, MAX_STT_JSON_BYTES, pid));
    return executeWithRetry(pid, fn, r);
  };

  return {
    providerId: pid,
    async submitJob(rawReq, o) {
      const r = pz(SubmitZ, rawReq, pid);
      validateProviderUrl(r.audioUrl, pid);
      if (r.webhookUrl) validateProviderUrl(r.webhookUrl, pid);
      const sp = buildSubmit(ctx, r);
      const raw = await run(
        sp.url,
        "POST",
        sp.body,
        o,
        o?.idempotencyKey ? "idempotent" : "submit_without_key",
      );
      const fid = pid === "kimi" ? "kimi_sync" : undefined;
      const { errorMessage: _e, ...res } = parseWire(ctx, raw, fid, r.assetSha256, pid === "kimi");
      return res;
    },
    async getJobStatus(rawId, sha, o) {
      const id = pz(SafeIdentifierSchema, rawId, pid);
      const raw = await run(jobUrl(ctx, id, "status"), "GET", undefined, o);
      return parseWire(ctx, raw, id, sha, true);
    },
    async cancelJob(rawId, o) {
      const id = pz(SafeIdentifierSchema, rawId, pid);
      await run(jobUrl(ctx, id, "cancel"), pid === "assemblyai" ? "DELETE" : "POST", undefined, o);
    },
  };
}

export const createAssemblyAiSttAdapter = (c: SubCfg) =>
  createCloudSttAdapter({ ...c, provider: "assemblyai" });
export const createRunPodSttAdapter = (c: SubCfg) =>
  createCloudSttAdapter({ ...c, provider: "runpod" });
export const createKimiSttAdapter = (c: SubCfg) =>
  createCloudSttAdapter({ ...c, provider: "kimi" });
