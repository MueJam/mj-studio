import {
  type ILedgerSqlExecutor,
  LedgerValidationError,
  type SettleBillingWebhookInput,
  settleBillingWebhook,
} from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { buildAppOriginUrl } from "../auth/config";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import {
  getValidatedBodyBytes,
  isJsonContentType,
  MAX_REQUEST_BODY_BYTES,
} from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IBillingAccountReader } from "./billing/account-reader";
import { assertPaymobCheckoutUrl, type IBillingAdapter } from "./billing/adapter";
import { type BillingConfig, getBillingProduct, type PaymentMethod } from "./billing/catalog";
import { mapPaymobEventToSettlement, parsePaymobCallbackBytes } from "./billing/events";
import { verifyPaymobHmacSignature } from "./billing/signature";

export * from "./billing/account-reader";
export * from "./billing/adapter";
export * from "./billing/catalog";
export * from "./billing/events";
export * from "./billing/signature";

export const MAX_CHECKOUT_FORM_BYTES = 4_096;
const MAX_BODY_READ_ITERATIONS = 8_192;
const EGYPT_WALLET_PHONE_REGEX = /^01[0125]\d{8}$/;

const CHECKOUT_JSON_SCHEMA = z
  .object({
    productKey: z.string().min(1).max(64),
    paymentMethod: z.enum(["card", "wallet"]).default("card"),
    walletPhone: z.string().regex(EGYPT_WALLET_PHONE_REGEX).optional(),
  })
  .strict();

export const BILLING_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/payments/paymob-callback", kind: "webhook" },
] as const;

export interface BillingHandlerDeps {
  readonly config: BillingConfig;
  readonly adapter: IBillingAdapter;
  readonly accountReader: IBillingAccountReader;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly nowFn?: () => number;
}

export interface BillingHandlers {
  checkout(c: Context<EdgeEnv>): Promise<Response>;
  webhook(c: Context<EdgeEnv>): Promise<Response>;
}

type BodyReadResult =
  | { readonly status: "ok"; readonly bytes: Uint8Array }
  | { readonly status: "too_large" }
  | { readonly status: "unreadable" };

type CheckoutParseResult =
  | {
      readonly ok: true;
      readonly productKey: string;
      readonly paymentMethod: PaymentMethod;
      readonly walletPhone?: string;
    }
  | { readonly ok: false; readonly response: Response };

export function createBillingHandlers(deps: BillingHandlerDeps): BillingHandlers {
  return {
    checkout: (c) => handleCheckout(c, deps),
    webhook: (c) => handleWebhook(c, deps),
  };
}

export function registerBillingRoutes(app: Hono<EdgeEnv>, deps: BillingHandlerDeps): void {
  const handlers = createBillingHandlers(deps);
  app.post("/api/payments/paymob", handlers.checkout);
  app.post("/api/billing/checkout", handlers.checkout);
  app.post("/api/payments/paymob-callback", handlers.webhook);
}

export function buildCheckoutReturnUrls(appOrigin: string): {
  readonly successUrl: string;
  readonly cancelUrl: string;
} {
  return {
    successUrl: buildAppOriginUrl(appOrigin, "/billing/success"),
    cancelUrl: buildAppOriginUrl(appOrigin, "/billing/cancel"),
  };
}

async function handleCheckout(c: Context<EdgeEnv>, deps: BillingHandlerDeps): Promise<Response> {
  const userId = getOwnerId(c);
  const parsed = await readCheckoutRequest(c);
  if (!parsed.ok) return parsed.response;
  if (parsed.paymentMethod === "wallet" && parsed.walletPhone === undefined) {
    return jsonError(
      400,
      "invalid_request",
      "Wallet checkout requires a valid Egyptian mobile number.",
    );
  }
  const product = getBillingProduct(parsed.productKey);
  if (product === null) return jsonError(400, "unknown_product", "Unknown billing product.");
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const eligibilityError = await checkEligibility(product, userId, nowMs, deps.accountReader);
  if (eligibilityError !== null) return eligibilityError;
  const urls = buildCheckoutReturnUrls(deps.config.appOrigin);
  let sessionUrl: string;
  try {
    const session = await deps.adapter.createCheckoutSession({
      userId,
      product,
      paymentMethod: parsed.paymentMethod,
      ...(parsed.walletPhone !== undefined ? { walletPhone: parsed.walletPhone } : {}),
      successUrl: urls.successUrl,
      cancelUrl: urls.cancelUrl,
    });
    sessionUrl = assertPaymobCheckoutUrl(session.url);
  } catch {
    return jsonError(502, "billing_unavailable", "Billing provider is unavailable.");
  }
  c.header("Cache-Control", "no-store");
  c.header("Location", sessionUrl);
  return c.body(null, 303);
}

async function checkEligibility(
  product: ReturnType<typeof getBillingProduct> & object,
  userId: string,
  nowMs: number,
  accountReader: IBillingAccountReader,
): Promise<Response | null> {
  const hasPaid = await accountReader.hasLivePaidSubscription(userId, nowMs);
  if (product.mode === "subscription") {
    return hasPaid
      ? jsonError(409, "subscription_already_active", "An active subscription already exists.")
      : null;
  }
  if (!product.requiresPaidSubscription || hasPaid) return null;
  return jsonError(403, "paid_subscription_required", "An active paid subscription is required.");
}

async function readCheckoutRequest(c: Context<EdgeEnv>): Promise<CheckoutParseResult> {
  const contentType =
    (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (isJsonContentType(contentType)) return parseJsonCheckout(c);
  if (contentType === "application/x-www-form-urlencoded") return parseFormCheckout(c);
  return {
    ok: false,
    response: jsonError(
      415,
      "unsupported_media_type",
      "Checkout requires JSON or form-urlencoded.",
    ),
  };
}

async function parseJsonCheckout(c: Context<EdgeEnv>): Promise<CheckoutParseResult> {
  const contextBytes = c.get("validatedJsonBytes") as Uint8Array | undefined;
  const readResult =
    contextBytes !== undefined
      ? ({ status: "ok", bytes: contextBytes } as const)
      : await readRawBodyBounded(c.req.raw, MAX_REQUEST_BODY_BYTES);
  if (readResult.status === "too_large") {
    return {
      ok: false,
      response: jsonError(413, "payload_too_large", "Request body exceeds limit."),
    };
  }
  if (readResult.status === "unreadable") {
    return {
      ok: false,
      response: jsonError(400, "invalid_body", "Request body could not be read."),
    };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(utf8Decode(readResult.bytes));
  } catch {
    return {
      ok: false,
      response: jsonError(400, "invalid_request", "Checkout body is not valid JSON."),
    };
  }
  const parsed = CHECKOUT_JSON_SCHEMA.safeParse(parsedJson);
  if (!parsed.success) {
    return { ok: false, response: jsonError(400, "invalid_request", "Checkout body is invalid.") };
  }
  return {
    ok: true,
    productKey: parsed.data.productKey,
    paymentMethod: parsed.data.paymentMethod,
    ...(parsed.data.walletPhone !== undefined ? { walletPhone: parsed.data.walletPhone } : {}),
  };
}

async function parseFormCheckout(c: Context<EdgeEnv>): Promise<CheckoutParseResult> {
  const contextBytes = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (contextBytes !== undefined && contextBytes.byteLength > MAX_CHECKOUT_FORM_BYTES) {
    return { ok: false, response: formTooLarge() };
  }
  const readResult = await readRawBodyBounded(c.req.raw, MAX_CHECKOUT_FORM_BYTES);
  if (readResult.status === "too_large") return { ok: false, response: formTooLarge() };
  if (readResult.status === "unreadable") {
    return {
      ok: false,
      response: jsonError(400, "invalid_body", "Checkout form could not be read."),
    };
  }
  const params = new URLSearchParams(utf8Decode(readResult.bytes));
  const keys = Array.from(params.keys());
  const values = params.getAll("product_key");
  if (keys.length !== 1 || keys[0] !== "product_key" || values.length !== 1) {
    return { ok: false, response: jsonError(400, "invalid_request", "Checkout form is invalid.") };
  }
  const productKey = values[0] ?? "";
  if (productKey.length === 0 || productKey.length > 64) {
    return { ok: false, response: jsonError(400, "invalid_request", "Checkout form is invalid.") };
  }
  return { ok: true, productKey, paymentMethod: "card" };
}

function formTooLarge(): Response {
  return jsonError(413, "payload_too_large", "Checkout form exceeds the 4096 byte limit.");
}

async function handleWebhook(c: Context<EdgeEnv>, deps: BillingHandlerDeps): Promise<Response> {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Webhook requires application/json.");
  }
  const rawBody = readValidatedWebhookBody(c);
  if (rawBody === null || rawBody.byteLength === 0) {
    return jsonError(400, "invalid_event", "Webhook event is invalid.");
  }
  const event = parsePaymobCallbackBytes(rawBody);
  if (event === null) return jsonError(400, "invalid_event", "Webhook event is invalid.");
  const hmacHex = c.req.query("hmac");
  const valid = await verifyPaymobHmacSignature({
    obj: event.obj,
    hmacHex,
    secret: deps.config.paymobHmacSecret,
  });
  if (!valid) {
    return jsonError(400, "invalid_signature", "Webhook signature verification failed.");
  }
  const mapped = mapPaymobEventToSettlement(event);
  if (mapped.kind === "ignore") return jsonResponse(200, { received: true, ignored: true });
  if (mapped.kind === "invalid") {
    return jsonError(400, "invalid_event", "Webhook event metadata is invalid.");
  }
  return settleMappedEvent(deps, mapped.input);
}

function readValidatedWebhookBody(c: Context<EdgeEnv>): Uint8Array | null {
  try {
    return getValidatedBodyBytes(c);
  } catch {
    return null;
  }
}

async function settleMappedEvent(
  deps: BillingHandlerDeps,
  input: SettleBillingWebhookInput,
): Promise<Response> {
  try {
    // Single-statement PL/pgSQL (`READ COMMITTED + FOR UPDATE + UNIQUE(provider, provider_tx_id)`).
    const result = await settleBillingWebhook(deps.ledgerExecutor, input);
    if (!result.ok) {
      return jsonError(409, "settlement_rejected", "Billing settlement was rejected.");
    }
    return jsonResponse(200, { received: true });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return jsonError(400, "invalid_settlement_input", "Webhook settlement input is invalid.");
    }
    throw error;
  }
}

async function readRawBodyBounded(request: Request, maxBytes: number): Promise<BodyReadResult> {
  const body = request.body;
  if (body === null) return { status: "ok", bytes: new Uint8Array(0) };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (let iteration = 0; iteration < MAX_BODY_READ_ITERATIONS; iteration++) {
      const step = await readChunk(reader);
      if (step === null) return { status: "unreadable" };
      if (step.done) return { status: "ok", bytes: concatChunks(chunks, totalBytes) };
      totalBytes += step.value.byteLength;
      if (totalBytes > maxBytes) {
        await cancelReader(reader);
        return { status: "too_large" };
      }
      chunks.push(step.value);
    }
    await cancelReader(reader);
    return { status: "too_large" };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released.
    }
  }
}

async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<ReadableStreamReadResult<Uint8Array> | null> {
  try {
    return await reader.read();
  } catch {
    return null;
  }
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // Ignore cancel failures on an errored stream.
  }
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
