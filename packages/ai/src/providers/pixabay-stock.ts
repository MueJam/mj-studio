import { z } from "zod";
import { wrapRedirectErrorFetch } from "./elevenlabs-tts";
import { ProviderError } from "./errors";
import {
  type BaseHttpAdapterConfig,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { readBoundedJson, validateProviderUrl } from "./resilience";
import { parseWithProviderError } from "./schemas";
import { MAX_PROVIDER_JSON_BYTES, type ProviderCallOptions } from "./types";

export const PIXABAY_DEFAULT_BASE_URL = "https://pixabay.com/api";
export const PIXABAY_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "pixabay.com",
  "api.pixabay.com",
]);
export const PIXABAY_MEDIA_HOSTS: ReadonlySet<string> = new Set(["pixabay.com", "cdn.pixabay.com"]);

export const MAX_STOCK_QUERY_CHARS = 100;
export const MAX_STOCK_PER_PAGE = 50;

export type StockMediaKind = "image" | "video";

export interface StockMediaCandidate {
  readonly id: string;
  readonly provider: "pixabay";
  readonly kind: StockMediaKind;
  readonly previewUrl: string;
  readonly mediaUrl: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly durationSec?: number;
  readonly tags: readonly string[];
  readonly author: string;
}

export interface PixabaySearchRequest {
  readonly query: string;
  readonly kind?: StockMediaKind;
  readonly page?: number;
  readonly perPage?: number;
  readonly lang?: string;
}

export interface PixabayStockConfig extends Omit<BaseHttpAdapterConfig, "providerId" | "baseUrl"> {
  readonly providerId?: string;
  readonly baseUrl?: string;
  readonly allowedMediaHosts?: ReadonlySet<string>;
  readonly maxResponseBytes?: number;
}

export interface IStockSearchProvider {
  readonly providerId: string;
  search(
    request: PixabaySearchRequest,
    options?: ProviderCallOptions,
  ): Promise<readonly StockMediaCandidate[]>;
}

const SearchRequestSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_STOCK_QUERY_CHARS),
    kind: z.enum(["image", "video"]).default("image"),
    page: z.number().int().min(1).max(20).default(1),
    perPage: z.number().int().min(3).max(MAX_STOCK_PER_PAGE).default(12),
    lang: z
      .string()
      .regex(/^[a-z]{2}$/)
      .optional(),
  })
  .strict();

const ImageHitSchema = z.object({
  id: z.number().int().nonnegative(),
  tags: z.string().optional(),
  previewURL: z.string().min(1).optional(),
  webformatURL: z.string().min(1).optional(),
  largeImageURL: z.string().min(1).optional(),
  imageWidth: z.number().int().nonnegative().optional(),
  imageHeight: z.number().int().nonnegative().optional(),
  user: z.string().optional(),
});

const VideoRenditionSchema = z.object({
  url: z.string().min(1),
  width: z.number().int().nonnegative().optional(),
  height: z.number().int().nonnegative().optional(),
  thumbnail: z.string().optional(),
});

const VideoHitSchema = z.object({
  id: z.number().int().nonnegative(),
  tags: z.string().optional(),
  duration: z.number().nonnegative().optional(),
  user: z.string().optional(),
  videos: z
    .object({
      large: VideoRenditionSchema.optional(),
      medium: VideoRenditionSchema.optional(),
      small: VideoRenditionSchema.optional(),
      tiny: VideoRenditionSchema.optional(),
    })
    .optional(),
});

const ImageResponseSchema = z.object({ hits: z.array(ImageHitSchema).max(200) });
const VideoResponseSchema = z.object({ hits: z.array(VideoHitSchema).max(200) });

function parseTags(raw: string | undefined): readonly string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 16);
}

function safeMediaUrl(
  raw: string | undefined,
  providerId: string,
  allowedMediaHosts: ReadonlySet<string>,
): string | null {
  if (!raw) return null;
  try {
    return validateProviderUrl(raw, providerId, allowedMediaHosts).href;
  } catch {
    return null;
  }
}

function mapImageHits(
  hits: readonly z.infer<typeof ImageHitSchema>[],
  providerId: string,
  allowedMediaHosts: ReadonlySet<string>,
): StockMediaCandidate[] {
  const out: StockMediaCandidate[] = [];
  for (const hit of hits) {
    const mediaUrl = safeMediaUrl(
      hit.largeImageURL ?? hit.webformatURL,
      providerId,
      allowedMediaHosts,
    );
    const previewUrl = safeMediaUrl(
      hit.previewURL ?? hit.webformatURL,
      providerId,
      allowedMediaHosts,
    );
    if (!mediaUrl || !previewUrl) continue;
    out.push({
      id: `pixabay-img-${hit.id}`,
      provider: "pixabay",
      kind: "image",
      previewUrl,
      mediaUrl,
      widthPx: hit.imageWidth ?? 0,
      heightPx: hit.imageHeight ?? 0,
      tags: parseTags(hit.tags),
      author: hit.user ?? "pixabay",
    });
  }
  return out;
}

function mapVideoHits(
  hits: readonly z.infer<typeof VideoHitSchema>[],
  providerId: string,
  allowedMediaHosts: ReadonlySet<string>,
): StockMediaCandidate[] {
  const out: StockMediaCandidate[] = [];
  for (const hit of hits) {
    const best = hit.videos?.large ?? hit.videos?.medium ?? hit.videos?.small ?? hit.videos?.tiny;
    const mediaUrl = safeMediaUrl(best?.url, providerId, allowedMediaHosts);
    if (!mediaUrl) continue;
    const thumb = safeMediaUrl(best?.thumbnail, providerId, allowedMediaHosts) ?? mediaUrl;
    out.push({
      id: `pixabay-vid-${hit.id}`,
      provider: "pixabay",
      kind: "video",
      previewUrl: thumb,
      mediaUrl,
      widthPx: best?.width ?? 0,
      heightPx: best?.height ?? 0,
      ...(hit.duration !== undefined ? { durationSec: hit.duration } : {}),
      tags: parseTags(hit.tags),
      author: hit.user ?? "pixabay",
    });
  }
  return out;
}

/**
 * Creates a stateless Pixabay stock search adapter (`REQ-SEC-03`).
 * Enforces HTTPS-only allowlisted hosts, `redirect: "error"`, IP literal blocking,
 * bounded JSON parsing, per-request timeout, and API key redaction.
 */
export function createPixabayStockAdapter(config: PixabayStockConfig): IStockSearchProvider {
  const providerId = config.providerId ?? "pixabay";
  if (config.apiKey.trim().length === 0) {
    throw new ProviderError({
      code: "invalid_request",
      providerId,
      retryable: false,
      message: "Pixabay API key is required.",
    });
  }
  const allowedHosts = config.allowedHosts ?? PIXABAY_ALLOWED_HOSTS;
  const allowedMediaHosts = config.allowedMediaHosts ?? PIXABAY_MEDIA_HOSTS;
  const base = validateProviderUrl(
    config.baseUrl ?? PIXABAY_DEFAULT_BASE_URL,
    providerId,
    allowedHosts,
  );
  const rootPath = base.pathname.replace(/\/+$/, "");
  const maxBytes = config.maxResponseBytes ?? MAX_PROVIDER_JSON_BYTES;
  const fetchFn = wrapRedirectErrorFetch(providerId, config.fetchFn);
  const secrets = [config.apiKey];

  return {
    providerId,
    async search(
      rawRequest: PixabaySearchRequest,
      options?: ProviderCallOptions,
    ): Promise<readonly StockMediaCandidate[]> {
      const req = parseWithProviderError(
        SearchRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "PixabaySearchRequest",
      );
      const endpoint = new URL(
        req.kind === "video" ? `${base.origin}${rootPath}/videos/` : `${base.origin}${rootPath}/`,
      );
      endpoint.searchParams.set("key", config.apiKey);
      endpoint.searchParams.set("q", req.query);
      endpoint.searchParams.set("page", String(req.page));
      endpoint.searchParams.set("per_page", String(req.perPage));
      endpoint.searchParams.set("safesearch", "true");
      if (req.lang) endpoint.searchParams.set("lang", req.lang);

      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      return performHardenedFetch(
        {
          providerId,
          url: endpoint.href,
          init: { method: "GET", headers: { accept: "application/json" } },
          fetchFn,
          callerSignal: options?.signal,
          timeoutMs,
          secrets,
          nowFn: config.nowFn,
        },
        async (response) => {
          const json = await readBoundedJson(response, maxBytes, providerId);
          if (req.kind === "video") {
            const parsed = parseWithProviderError(
              VideoResponseSchema,
              json,
              "schema_validation_failed",
              providerId,
              "Pixabay video response",
            );
            return mapVideoHits(parsed.hits, providerId, allowedMediaHosts);
          }
          const parsed = parseWithProviderError(
            ImageResponseSchema,
            json,
            "schema_validation_failed",
            providerId,
            "Pixabay image response",
          );
          return mapImageHits(parsed.hits, providerId, allowedMediaHosts);
        },
      );
    },
  };
}
