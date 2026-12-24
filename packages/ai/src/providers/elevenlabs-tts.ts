import { type NonNegativeFlicks, nonNegativeFlicks, secondsToFlicks } from "@muejam/sdk";
import { z } from "zod";
import { ProviderError, type ProviderErrorCode } from "./errors";
import {
  type BaseHttpAdapterConfig,
  DEFAULT_RETRY_POLICY,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import {
  executeWithRetry,
  normalizeContentType,
  readBoundedBytes,
  readBoundedJson,
  validateProviderUrl,
} from "./resilience";
import { parseWithProviderError, SafeIdentifierSchema, TtsRequestSchema } from "./schemas";
import {
  ALLOWED_TTS_MIMES,
  DEFAULT_MAX_TTS_AUDIO_BYTES,
  type ITTSProvider,
  MAX_PROVIDER_JSON_BYTES,
  type ProviderCallOptions,
  type ProviderFetchFn,
  type TtsAudioMime,
  type TtsRequest,
  type TtsResponse,
} from "./types";

export const ELEVENLABS_DEFAULT_BASE_URL = "https://api.elevenlabs.io/v1";
export const ELEVENLABS_ALLOWED_HOSTS: ReadonlySet<string> = new Set(["api.elevenlabs.io"]);
export const ELEVENLABS_PREVIEW_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "api.elevenlabs.io",
  "cdn.elevenlabs.io",
  "storage.googleapis.com",
]);

const DEFAULT_RATE_HZ = 48_000;
const DEFAULT_AUDITION_TEXT = "أهلاً بك في استوديو معجم لصناعة المحتوى.";
const ALLOWED_MIMES: ReadonlySet<string> = new Set<string>(ALLOWED_TTS_MIMES);
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export type ITTS = ITTSProvider;
export type ElevenLabsCharAlignment = {
  readonly char: string;
  readonly startFlicks: NonNegativeFlicks;
  readonly endFlicks: NonNegativeFlicks;
};
export type ElevenLabsWordAlignment = {
  readonly word: string;
  readonly startFlicks: NonNegativeFlicks;
  readonly endFlicks: NonNegativeFlicks;
};
export type ElevenLabsRawAlignment = {
  readonly characters: readonly string[];
  readonly character_start_times_seconds: readonly number[];
  readonly character_end_times_seconds: readonly number[];
};
export type ElevenLabsTtsResponse = TtsResponse & {
  readonly durationFlicks?: NonNegativeFlicks;
  readonly alignment?: readonly ElevenLabsWordAlignment[];
  readonly characterAlignment?: readonly ElevenLabsCharAlignment[];
};
export type ElevenLabsVoiceSummary = {
  readonly voiceId: string;
  readonly name: string;
  readonly category?: string;
  readonly description?: string;
  readonly previewUrl?: string;
  readonly labels: Readonly<Record<string, string>>;
};
export type ElevenLabsAuditionRequest = {
  readonly voiceId: string;
  readonly text?: string;
  readonly modelId?: string;
  readonly outputMimeType?: TtsAudioMime;
};
export type ElevenLabsTtsConfig = Omit<BaseHttpAdapterConfig, "providerId" | "baseUrl"> & {
  readonly providerId?: string;
  readonly baseUrl?: string;
  readonly defaultModelId?: string;
  readonly maxAudioBytes?: number;
  readonly defaultSampleRateHz?: number;
};
export interface IElevenLabsTtsProvider extends ITTSProvider {
  synthesize(req: TtsRequest, opts?: ProviderCallOptions): Promise<ElevenLabsTtsResponse>;
  synthesizeWithTimestamps(
    req: TtsRequest,
    opts?: ProviderCallOptions,
  ): Promise<ElevenLabsTtsResponse>;
  listVoices(opts?: ProviderCallOptions): Promise<readonly ElevenLabsVoiceSummary[]>;
  auditionVoice(
    req: ElevenLabsAuditionRequest,
    opts?: ProviderCallOptions,
  ): Promise<ElevenLabsTtsResponse>;
}

const NumArr = z.array(z.number().finite().min(0)).max(25_000);
const AlignZ = z.object({
  characters: z.array(z.string().max(8)).max(25_000),
  character_start_times_seconds: NumArr,
  character_end_times_seconds: NumArr,
});
const TsZ = z.object({
  audio_base64: z.string().min(1),
  alignment: AlignZ.nullish(),
  normalized_alignment: AlignZ.nullish(),
});
const VoiceItemZ = z.object({
  voice_id: z.string().min(1).max(128),
  name: z.string().min(1).max(160),
  category: z.string().max(64).nullish(),
  description: z.string().max(512).nullish(),
  preview_url: z.string().max(1_024).nullish(),
  labels: z.record(z.string(), z.string()).nullish(),
});
const VoicesZ = z.object({ voices: z.array(VoiceItemZ).max(500) });
const AudZ = z.object({
  voiceId: SafeIdentifierSchema,
  text: z.string().trim().min(1).max(300).optional(),
  modelId: z.string().min(1).max(128).optional(),
  outputMimeType: z.enum(ALLOWED_TTS_MIMES).optional(),
});

const mkErr = (pid: string, code: ProviderErrorCode, message: string, cause?: unknown) =>
  new ProviderError({ code, providerId: pid, retryable: false, message, cause });

/** Wraps a `ProviderFetchFn` to enforce `redirect: "error"` on every outbound call. */
export function wrapRedirectErrorFetch(
  providerId: string,
  baseFetch?: ProviderFetchFn,
): ProviderFetchFn {
  const fn: ProviderFetchFn = baseFetch ?? ((input, init) => fetch(input, init));
  return async (input, init) => {
    try {
      return await fn(input, { ...init, redirect: "error" });
    } catch (err) {
      if (err instanceof Error && /redirect/i.test(err.message)) {
        throw mkErr(providerId, "http_error", "Provider redirect rejected.", err);
      }
      throw err;
    }
  };
}

function decodeB64(b64: string, maxB: number, pid: string): Uint8Array {
  const s = b64.replace(/\s+/g, "");
  if (!s || s.length % 4 !== 0 || !BASE64_RE.test(s)) {
    throw mkErr(pid, "schema_validation_failed", "Bad base64.");
  }
  if (Math.floor((s.length * 3) / 4) > maxB) {
    throw mkErr(pid, "response_too_large", "Audio too large.");
  }
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function mapVoice(v: z.infer<typeof VoiceItemZ>, pid: string): ElevenLabsVoiceSummary {
  let previewUrl: string | undefined;
  if (v.preview_url?.trim()) {
    try {
      previewUrl = validateProviderUrl(v.preview_url, pid, ELEVENLABS_PREVIEW_ALLOWED_HOSTS).href;
    } catch {
      previewUrl = undefined;
    }
  }
  return {
    voiceId: v.voice_id,
    name: v.name,
    labels: v.labels ?? {},
    category: v.category ?? undefined,
    description: v.description ?? undefined,
    previewUrl,
  };
}

function flushWord(
  words: ElevenLabsWordAlignment[],
  buf: string,
  s: number,
  e: number,
  prev: number,
): number {
  const word = buf.trim();
  if (!word) return prev;
  const start = Math.max(prev, s);
  const end = Math.max(start + 1, e);
  words.push({ word, startFlicks: nonNegativeFlicks(start), endFlicks: nonNegativeFlicks(end) });
  return end;
}

/** Converts ElevenLabs character alignment arrays into exact monotonic `int53` Flicks. */
export function convertElevenLabsAlignmentToFlicks(a: ElevenLabsRawAlignment) {
  const n = Math.min(
    a.characters.length,
    a.character_start_times_seconds.length,
    a.character_end_times_seconds.length,
  );
  const characters: ElevenLabsCharAlignment[] = [];
  const words: ElevenLabsWordAlignment[] = [];
  let cF = 0;
  let wF = 0;
  let ws = 0;
  let we = 0;
  let buf = "";
  for (let i = 0; i < n; i += 1) {
    const ch = a.characters[i] ?? "";
    const rs = Math.max(0, Number(secondsToFlicks(a.character_start_times_seconds[i] ?? 0)));
    const re = Math.max(rs, Number(secondsToFlicks(a.character_end_times_seconds[i] ?? 0)));
    const cs = Math.max(cF, rs);
    const ce = Math.max(cs + 1, re);
    characters.push({
      char: ch,
      startFlicks: nonNegativeFlicks(cs),
      endFlicks: nonNegativeFlicks(ce),
    });
    cF = ce;
    if (/\s/.test(ch)) {
      wF = flushWord(words, buf, ws, we, wF);
      buf = "";
      continue;
    }
    if (!buf) ws = rs;
    buf += ch;
    we = Math.max(we, re);
  }
  wF = flushWord(words, buf, ws, we, wF);
  return { characters, words, durationFlicks: nonNegativeFlicks(Math.max(cF, wF)) };
}

const mkRes = (
  pid: string,
  r: TtsRequest,
  mime: TtsAudioMime,
  audioBytes: Uint8Array,
  res: Response,
  defR?: number,
): ElevenLabsTtsResponse => ({
  providerId: pid,
  modelId: r.modelId,
  audioBytes,
  mimeType: mime,
  sampleRateHz: r.sampleRateHz ?? defR ?? DEFAULT_RATE_HZ,
  charactersProcessed: r.text.length,
  providerRequestId: res.headers.get("x-request-id")?.trim() || undefined,
});

async function parseBin(
  res: Response,
  pid: string,
  r: TtsRequest,
  maxB: number,
  defR?: number,
): Promise<ElevenLabsTtsResponse> {
  const mime = normalizeContentType(res.headers.get("content-type"));
  if (!mime || !ALLOWED_MIMES.has(mime)) {
    await res.body?.cancel();
    throw mkErr(pid, "invalid_content_type", `Bad MIME "${mime ?? ""}".`);
  }
  const bytes = await readBoundedBytes(res, maxB, pid);
  if (!bytes.byteLength) throw mkErr(pid, "schema_validation_failed", "Empty audio.");
  return mkRes(pid, r, mime as TtsAudioMime, bytes, res, defR);
}

async function parseTs(
  res: Response,
  pid: string,
  r: TtsRequest,
  maxB: number,
  defR?: number,
): Promise<ElevenLabsTtsResponse> {
  const maxJ = Math.ceil((maxB * 4) / 3) + MAX_PROVIDER_JSON_BYTES;
  const raw = await readBoundedJson(res, maxJ, pid);
  const p = parseWithProviderError(TsZ, raw, "schema_validation_failed", pid, "Ts");
  const bytes = decodeB64(p.audio_base64, maxB, pid);
  const rawA = p.normalized_alignment ?? p.alignment ?? undefined;
  const al = rawA ? convertElevenLabsAlignmentToFlicks(rawA) : undefined;
  const out = mkRes(pid, r, r.outputMimeType, bytes, res, defR);
  return al
    ? {
        ...out,
        durationFlicks: al.durationFlicks,
        alignment: al.words,
        characterAlignment: al.characters,
      }
    : out;
}

/** Creates a Web-standard ElevenLabs TTS adapter (`ITTSProvider` + voices & audition, `T-045`). */
export function createElevenLabsTtsAdapter(cfg: ElevenLabsTtsConfig): IElevenLabsTtsProvider {
  const pid = cfg.providerId ?? "elevenlabs";
  const base = validateProviderUrl(
    cfg.baseUrl ?? ELEVENLABS_DEFAULT_BASE_URL,
    pid,
    cfg.allowedHosts ?? ELEVENLABS_ALLOWED_HOSTS,
  );
  const root = `${base.origin}${base.pathname.replace(/\/+$/, "")}`;
  const maxB = cfg.maxAudioBytes ?? DEFAULT_MAX_TTS_AUDIO_BYTES;
  const retryPolicy = cfg.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const fetchFn = wrapRedirectErrorFetch(pid, cfg.fetchFn);
  const secrets = [cfg.apiKey];

  const run = <T>(
    url: string,
    init: RequestInit,
    consume: (r: Response) => Promise<T>,
    o?: ProviderCallOptions,
  ) =>
    executeWithRetry(
      pid,
      () =>
        performHardenedFetch(
          {
            providerId: pid,
            url,
            init,
            fetchFn,
            callerSignal: o?.signal,
            timeoutMs: resolveTimeoutMs(o, cfg.timeoutMs),
            secrets,
            nowFn: cfg.nowFn,
          },
          consume,
        ),
      { retryPolicy, callerSignal: o?.signal, sleepFn: cfg.sleepFn, randomFn: cfg.randomFn },
    );

  const post = (r: TtsRequest, accept: string, o?: ProviderCallOptions): RequestInit => {
    const h: Record<string, string> = {
      "content-type": "application/json",
      accept,
      "xi-api-key": cfg.apiKey,
    };
    if (o?.idempotencyKey) h["idempotency-key"] = o.idempotencyKey;
    return {
      method: "POST",
      headers: h,
      body: JSON.stringify({ model_id: r.modelId, text: r.text }),
    };
  };

  const synthesize: IElevenLabsTtsProvider["synthesize"] = async (raw, o) => {
    const r = parseWithProviderError(TtsRequestSchema, raw, "invalid_request", pid, "Tts");
    const u = `${root}/text-to-speech/${encodeURIComponent(r.voiceId)}`;
    return run(
      u,
      post(r, r.outputMimeType, o),
      (res) => parseBin(res, pid, r, maxB, cfg.defaultSampleRateHz),
      o,
    );
  };

  const synthesizeWithTimestamps: IElevenLabsTtsProvider["synthesizeWithTimestamps"] = async (
    raw,
    o,
  ) => {
    const r = parseWithProviderError(TtsRequestSchema, raw, "invalid_request", pid, "Tts");
    const u = `${root}/text-to-speech/${encodeURIComponent(r.voiceId)}/with-timestamps`;
    return run(
      u,
      post(r, "application/json", o),
      (res) => parseTs(res, pid, r, maxB, cfg.defaultSampleRateHz),
      o,
    );
  };

  const listVoices: IElevenLabsTtsProvider["listVoices"] = async (o) => {
    const h = { accept: "application/json", "xi-api-key": cfg.apiKey };
    return run(
      `${root}/voices`,
      { method: "GET", headers: h },
      async (res) => {
        const json = await readBoundedJson(res, MAX_PROVIDER_JSON_BYTES * 4, pid);
        const parsed = parseWithProviderError(VoicesZ, json, "schema_validation_failed", pid, "V");
        return parsed.voices.map((v) => mapVoice(v, pid));
      },
      o,
    );
  };

  const auditionVoice: IElevenLabsTtsProvider["auditionVoice"] = async (raw, o) => {
    const r = parseWithProviderError(AudZ, raw, "invalid_request", pid, "Aud");
    const modelId = r.modelId ?? cfg.defaultModelId;
    if (!modelId) throw mkErr(pid, "invalid_request", "Missing modelId for audition.");
    const req: TtsRequest = {
      modelId,
      voiceId: r.voiceId,
      text: r.text ?? DEFAULT_AUDITION_TEXT,
      outputMimeType: r.outputMimeType ?? "audio/mpeg",
    };
    return synthesize(req, o);
  };

  return { providerId: pid, synthesize, synthesizeWithTimestamps, listVoices, auditionVoice };
}
