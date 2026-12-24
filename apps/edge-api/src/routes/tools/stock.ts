import type { Context, Hono } from "hono";
import { STOCK_EGRESS_HOSTS, validateEgressUrl } from "../../egress/url-policy";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const MAX_STOCK_QUERY_LEN = 100;
const ALLOWED_KINDS = new Set(["image", "video", "sfx"]);
const FORBIDDEN_URL_PARAMS = ["url", "target", "endpoint", "host", "redirect"] as const;

export interface StockSearchItem {
  readonly id: string;
  readonly provider: string;
  readonly kind: "image" | "video" | "sfx";
  readonly previewUrl: string;
  readonly mediaUrl: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly durationSec?: number;
  readonly tags: readonly string[];
  readonly author: string;
}

export interface IStockSearchPort {
  search(input: {
    readonly query: string;
    readonly kind: "image" | "video" | "sfx";
    readonly page: number;
    readonly perPage: number;
  }): Promise<readonly StockSearchItem[]>;
}

function isSafeStockUrl(rawUrl: string): boolean {
  try {
    validateEgressUrl(rawUrl, STOCK_EGRESS_HOSTS);
    return true;
  } catch {
    return false;
  }
}

type ParsedStockQuery = {
  readonly query: string;
  readonly kind: "image" | "video" | "sfx";
  readonly page: number;
  readonly perPage: number;
};

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const num = Number(raw ?? String(fallback));
  return Number.isFinite(num) ? Math.min(Math.max(min, Math.trunc(num)), max) : fallback;
}

function parseStockQuery(c: Context<EdgeEnv>): ParsedStockQuery | Response {
  if (FORBIDDEN_URL_PARAMS.some((key) => c.req.query(key) !== undefined)) {
    return jsonError(400, "url_override_forbidden", "Arbitrary URL parameters are forbidden.");
  }
  const query = (c.req.query("q") ?? "").trim();
  if (query.length === 0) {
    return jsonError(400, "invalid_query", "Query parameter q is required.");
  }
  if (query.length > MAX_STOCK_QUERY_LEN) {
    return jsonError(400, "query_too_long", `Query must be <= ${MAX_STOCK_QUERY_LEN} characters.`);
  }
  if (/(?:[a-z][a-z0-9+.-]*:|)\/\//i.test(query)) {
    return jsonError(400, "url_in_query_forbidden", "Query must not contain arbitrary URLs.");
  }
  const rawKind = (c.req.query("kind") ?? "image").toLowerCase();
  if (!ALLOWED_KINDS.has(rawKind)) {
    return jsonError(400, "invalid_kind", "kind must be image, video, or sfx.");
  }
  return {
    query,
    kind: rawKind as "image" | "video" | "sfx",
    page: clampInt(c.req.query("page"), 1, 1, 20),
    perPage: clampInt(c.req.query("perPage"), 12, 3, 50),
  };
}

async function handleStockSearch(c: Context<EdgeEnv>, stock: IStockSearchPort): Promise<Response> {
  getOwnerId(c);
  const parsed = parseStockQuery(c);
  if (parsed instanceof Response) return parsed;
  try {
    const rawItems = await stock.search(parsed);
    const items = rawItems.filter(
      (item) => isSafeStockUrl(item.mediaUrl) && isSafeStockUrl(item.previewUrl),
    );
    return jsonResponse(200, { items, page: parsed.page, perPage: parsed.perPage });
  } catch {
    return jsonError(502, "stock_unavailable", "Stock search provider is unavailable.");
  }
}

export function registerToolsStockRoutes(app: Hono<EdgeEnv>, stock: IStockSearchPort): void {
  app.get("/api/tools/stock-search", (c) => handleStockSearch(c, stock));
}
