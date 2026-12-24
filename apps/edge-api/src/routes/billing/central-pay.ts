import {
  type BillingPeriod,
  type ILedgerSqlExecutor,
  LedgerValidationError,
  type SettleBillingWebhookInput,
  settleBillingWebhook,
} from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { buildAppOriginUrl } from "../../auth/config";
import { timingSafeEqualBytes, utf8Decode, utf8Encode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import type { IBillingAccountReader } from "./account-reader";
import { type BillingProduct, getBillingProduct } from "./catalog";

const HMAC_SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export const CENTRAL_PAY_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/payments/central/webhook", kind: "webhook" },
] as const;

export interface CentralPayConfig {
  readonly appOrigin: string;
  readonly webhookSecret: string;
  readonly allowedCheckoutHosts?: readonly string[];
}

export interface CentralPaySessionRequest {
  readonly userId: string;
  readonly sku: string;
  readonly product: BillingProduct;
  readonly billingPeriod: BillingPeriod;
  readonly currency: string;
  readonly amountCents: number;
  readonly successUrl: string;
  readonly cancelUrl: string;
}

export interface CentralPaySessionResult {
  readonly sessionId: string;
  readonly checkoutUrl: string;
  readonly expiresAtMs: number;
}

export interface ICentralPayAdapter {
  createSession(input: CentralPaySessionRequest): Promise<CentralPaySessionResult>;
}

export interface CentralPayHandlerDeps {
  readonly config: CentralPayConfig;
  readonly adapter: ICentralPayAdapter;
  readonly accountReader: IBillingAccountReader;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly nowFn?: () => number;
}

const initiateSchema = z
  .object({
    sku: z.string().trim().min(1).max(64),
    billingPeriod: z.enum(["monthly", "annual"]).optional(),
    currency: z.string().trim().length(3).optional(),
  })
  .strict();

const webhookPayloadSchema = z
  .object({
    txId: z.string().trim().min(1).max(128),
    userId: z.string().min(1).max(64),
    sku: z.string().trim().min(1).max(64),
    status: z.enum(["paid", "succeeded", "refunded", "failed", "pending"]),
    amountCents: z.number().int().nonnegative(),
    currency: z.string().trim().length(3),
    billingPeriod: z.enum(["monthly", "annual"]),
  })
  .strict();

type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

function decodeHexSha256(headerValue: string | undefined): Uint8Array | null {
  if (headerValue === undefined) return null;
  const trimmed = headerValue.trim();
  const hex = trimmed.toLowerCase().startsWith("sha256=") ? trimmed.slice(7) : trimmed;
  if (!HMAC_SHA256_HEX_RE.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function computeHmacSha256Bytes(secret: string, rawBody: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, rawBody as BufferSource);
  return new Uint8Array(digest);
}

/** Computes lowercase hex HMAC-SHA256 over raw Central Pay webhook bytes via WebCrypto. */
export async function computeCentralPaySignatureHex(
  secret: string,
  rawBody: Uint8Array,
): Promise<string> {
  const digest = await computeHmacSha256Bytes(secret, rawBody);
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verifies `x-central-signature` against raw webhook bytes in constant time. */
export async function verifyCentralPaySignature(
  secret: string,
  rawBody: Uint8Array,
  signatureHeader: string | undefined,
): Promise<boolean> {
  if (secret.length === 0) return false;
  const candidate = decodeHexSha256(signatureHeader);
  if (candidate === null) return false;
  const expected = await computeHmacSha256Bytes(secret, rawBody);
  return timingSafeEqualBytes(expected, candidate);
}

function validateCheckoutUrl(raw: string, allowedHosts?: readonly string[]): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (allowedHosts !== undefined && !allowedHosts.includes(url.hostname)) return null;
  return url.href;
}

function parseJsonStrict<T>(c: Context<EdgeEnv>, schema: z.ZodType<T>): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Request body is invalid.");
}

async function checkInitiateEligibility(
  product: BillingProduct,
  userId: string,
  nowMs: number,
  reader: IBillingAccountReader,
): Promise<Response | null> {
  const hasPaid = await reader.hasLivePaidSubscription(userId, nowMs);
  if (product.mode === "subscription") {
    return hasPaid
      ? jsonError(409, "subscription_already_active", "An active subscription already exists.")
      : null;
  }
  if (!product.requiresPaidSubscription || hasPaid) return null;
  return jsonError(403, "paid_subscription_required", "An active paid subscription is required.");
}

function validateInitiateCatalogMatch(
  body: z.infer<typeof initiateSchema>,
  product: BillingProduct,
): Response | null {
  if (body.billingPeriod !== undefined && body.billingPeriod !== product.billingPeriod) {
    return jsonError(400, "invalid_billing_period", "Billing period does not match catalog SKU.");
  }
  if (body.currency !== undefined && body.currency.toUpperCase() !== product.currency) {
    return jsonError(400, "invalid_currency", "Currency does not match catalog SKU.");
  }
  return null;
}

async function handleInitiate(c: Context<EdgeEnv>, deps: CentralPayHandlerDeps): Promise<Response> {
  const userId = getOwnerId(c);
  const body = parseJsonStrict(c, initiateSchema);
  if (body instanceof Response) return body;
  const product = getBillingProduct(body.sku);
  if (product === null) return jsonError(400, "unknown_product", "Unknown billing product.");
  const catalogErr = validateInitiateCatalogMatch(body, product);
  if (catalogErr !== null) return catalogErr;
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const eligibilityErr = await checkInitiateEligibility(product, userId, nowMs, deps.accountReader);
  if (eligibilityErr !== null) return eligibilityErr;
  return createCentralSession(deps, userId, product);
}

async function createCentralSession(
  deps: CentralPayHandlerDeps,
  userId: string,
  product: BillingProduct,
): Promise<Response> {
  let session: CentralPaySessionResult;
  try {
    session = await deps.adapter.createSession({
      userId,
      sku: product.productKey,
      product,
      billingPeriod: product.billingPeriod,
      currency: product.currency,
      amountCents: product.amountCents,
      successUrl: buildAppOriginUrl(deps.config.appOrigin, "/billing/success"),
      cancelUrl: buildAppOriginUrl(deps.config.appOrigin, "/billing/cancel"),
    });
  } catch {
    return jsonError(502, "billing_unavailable", "Central Pay provider is unavailable.");
  }
  const safeUrl = validateCheckoutUrl(session.checkoutUrl, deps.config.allowedCheckoutHosts);
  if (
    safeUrl === null ||
    session.sessionId.trim().length === 0 ||
    !Number.isSafeInteger(session.expiresAtMs) ||
    session.expiresAtMs <= 0
  ) {
    return jsonError(502, "billing_unavailable", "Central Pay returned an invalid session.");
  }
  return jsonResponse(201, {
    sessionId: session.sessionId,
    checkoutUrl: safeUrl,
    expiresAtMs: session.expiresAtMs,
  });
}

function buildSettlementInput(
  payload: WebhookPayload,
  product: BillingProduct,
): SettleBillingWebhookInput | Response {
  const actualCurrency = payload.currency.toUpperCase();
  if (
    payload.amountCents !== product.amountCents ||
    actualCurrency !== product.currency ||
    payload.billingPeriod !== product.billingPeriod
  ) {
    return jsonError(400, "catalog_mismatch", "Webhook payment does not match catalog terms.");
  }
  const isRefund = payload.status === "refunded";
  return {
    userId: payload.userId,
    provider: "central_pay",
    providerTxId: isRefund ? `refund:${payload.txId}` : payload.txId,
    eventKind: isRefund ? "refund" : product.eventKind,
    expectedAmountCents: product.amountCents,
    actualAmountCents: payload.amountCents,
    expectedCurrency: product.currency,
    actualCurrency,
    expectedPeriod: product.billingPeriod,
    actualPeriod: payload.billingPeriod,
    creditGrant: product.creditGrant,
    metadata: { central_tx_id: payload.txId, sku: product.productKey },
  };
}

function parseWebhookPayload(rawBody: Uint8Array): WebhookPayload | null {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(utf8Decode(rawBody));
  } catch {
    return null;
  }
  const parsed = webhookPayloadSchema.safeParse(rawJson);
  return parsed.success ? parsed.data : null;
}

async function settleCentralWebhook(
  deps: CentralPayHandlerDeps,
  input: SettleBillingWebhookInput,
): Promise<Response> {
  try {
    const result = await settleBillingWebhook(deps.ledgerExecutor, input);
    if (!result.ok) {
      return jsonError(409, "settlement_rejected", "Billing settlement was rejected.");
    }
    return jsonResponse(200, {
      received: true,
      idempotentReplay: result.idempotentReplay,
      ledgerId: result.ledgerId,
      availableAfter: result.availableAfter,
    });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return jsonError(400, "invalid_settlement_input", "Webhook settlement input is invalid.");
    }
    throw error;
  }
}

async function handleWebhook(c: Context<EdgeEnv>, deps: CentralPayHandlerDeps): Promise<Response> {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Webhook requires application/json.");
  }
  let rawBody: Uint8Array;
  try {
    rawBody = getValidatedBodyBytes(c);
  } catch {
    return jsonError(400, "invalid_event", "Webhook body is missing.");
  }
  if (rawBody.byteLength === 0) return jsonError(400, "invalid_event", "Webhook body is empty.");
  const validSig = await verifyCentralPaySignature(
    deps.config.webhookSecret,
    rawBody,
    c.req.header("x-central-signature"),
  );
  if (!validSig) {
    return jsonError(401, "invalid_signature", "Webhook signature verification failed.");
  }
  const payload = parseWebhookPayload(rawBody);
  if (payload === null || !isUuid(payload.userId)) {
    return jsonError(400, "invalid_event", "Webhook event payload is invalid.");
  }
  if (payload.status === "failed" || payload.status === "pending") {
    return jsonResponse(200, { received: true, ignored: true });
  }
  const product = getBillingProduct(payload.sku);
  if (product === null) return jsonError(400, "unknown_product", "Unknown billing product.");
  const settlementInput = buildSettlementInput(payload, product);
  if (settlementInput instanceof Response) return settlementInput;
  return settleCentralWebhook(deps, settlementInput);
}

/** Registers Central Pay session initiation and HMAC-SHA256 webhook routes. */
export function registerCentralPayRoutes(app: Hono<EdgeEnv>, deps: CentralPayHandlerDeps): void {
  app.post("/api/payments/central/initiate", (c) => handleInitiate(c, deps));
  app.post("/api/payments/central/webhook", (c) => handleWebhook(c, deps));
}
