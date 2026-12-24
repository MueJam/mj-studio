import { z } from "zod";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { createEgressClient, type EgressClient, type EgressFetchFn } from "../../egress";
import { createHostAllowlist } from "../../egress/url-policy";
import type { BillingConfig, BillingProduct, PaymentMethod } from "./catalog";

export const PAYMOB_HOST = "accept.paymob.com";
const PAYMOB_BASE_URL = `https://${PAYMOB_HOST}/api`;
const PAYMOB_EGRESS_HOSTS = createHostAllowlist([PAYMOB_HOST]);
const PAYMOB_RESPONSE_MAX_BYTES = 64 * 1024;
const PAYMOB_REQUEST_TIMEOUT_MS = 10_000;

export type BillingProviderErrorCode = "provider_unavailable" | "invalid_provider_response";

export class BillingProviderError extends Error {
  readonly code: BillingProviderErrorCode;

  constructor(code: BillingProviderErrorCode, message: string) {
    super(message);
    this.name = "BillingProviderError";
    this.code = code;
  }
}

export interface CheckoutSessionRequest {
  readonly userId: string;
  readonly product: BillingProduct;
  readonly paymentMethod: PaymentMethod;
  readonly walletPhone?: string;
  readonly customerEmail?: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
}

export interface CheckoutSession {
  readonly id: string;
  readonly url: string;
}

export interface IBillingAdapter {
  createCheckoutSession(input: CheckoutSessionRequest): Promise<CheckoutSession>;
}

export interface PaymobBillingAdapterOptions {
  readonly config: Pick<
    BillingConfig,
    "paymobApiKey" | "paymobIntegrationId" | "paymobWalletIntegrationId" | "paymobIframeId"
  >;
  readonly egress?: EgressClient;
  readonly fetchFn?: EgressFetchFn;
}

const authTokenSchema = z.object({ token: z.string().min(1) });
const orderSchema = z.object({ id: z.union([z.number().int().positive(), z.string().min(1)]) });
const paymentKeySchema = z.object({ token: z.string().min(1) });
const walletPaySchema = z.object({ redirect_url: z.string().min(1).max(2_048) });

/** Deterministic merchant_order_id encoding non-PII billing intent for Paymob callbacks. */
export function buildPaymobMerchantOrderId(userId: string, productKey: string): string {
  return `mjs|${userId}|${productKey}|${randomUuid()}`;
}

export function assertPaymobCheckoutUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BillingProviderError("invalid_provider_response", "Paymob checkout URL is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== PAYMOB_HOST ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new BillingProviderError(
      "invalid_provider_response",
      "Paymob checkout URL is not trusted.",
    );
  }
  return url.href;
}

async function postPaymobJson<T>(
  egress: EgressClient,
  path: string,
  body: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  let responseBytes: Uint8Array;
  try {
    const res = await egress.fetch(
      `${PAYMOB_BASE_URL}${path}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
      },
      {
        allowedMimeTypes: new Set(["application/json"]),
        maxResponseBytes: PAYMOB_RESPONSE_MAX_BYTES,
        timeoutMs: PAYMOB_REQUEST_TIMEOUT_MS,
      },
    );
    responseBytes = res.bytes;
  } catch {
    throw new BillingProviderError("provider_unavailable", "Paymob provider is unavailable.");
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(utf8Decode(responseBytes));
  } catch {
    throw new BillingProviderError("invalid_provider_response", "Paymob response is invalid.");
  }
  const parsed = schema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new BillingProviderError("invalid_provider_response", "Paymob response is invalid.");
  }
  return parsed.data;
}

function buildBillingData(email: string | undefined, phone: string | undefined) {
  return {
    apartment: "NA",
    email: email ?? "billing@muejam.com",
    floor: "NA",
    first_name: "Muejam",
    street: "NA",
    building: "NA",
    phone_number: phone ?? "+201000000000",
    shipping_method: "NA",
    postal_code: "NA",
    city: "Cairo",
    country: "EG",
    last_name: "Creator",
    state: "NA",
  };
}

/**
 * Pure Web-standard Paymob 3-step checkout adapter (`auth/tokens` → `ecommerce/orders` →
 * `acceptance/payment_keys` → iframe or mobile wallet redirect) via allowlisted egress.
 */
export function createPaymobBillingAdapter(options: PaymobBillingAdapterOptions): IBillingAdapter {
  const { config } = options;
  if (config.paymobApiKey.trim().length === 0) {
    throw new BillingProviderError("provider_unavailable", "Paymob API key is missing.");
  }
  const egress =
    options.egress ??
    createEgressClient({
      allowedHosts: PAYMOB_EGRESS_HOSTS,
      ...(options.fetchFn !== undefined ? { fetchFn: options.fetchFn } : {}),
    });

  return {
    async createCheckoutSession(input) {
      const auth = await postPaymobJson(
        egress,
        "/auth/tokens",
        { api_key: config.paymobApiKey },
        authTokenSchema,
      );
      const merchantOrderId = buildPaymobMerchantOrderId(input.userId, input.product.productKey);
      const order = await postPaymobJson(
        egress,
        "/ecommerce/orders",
        {
          auth_token: auth.token,
          delivery_needed: "false",
          amount_cents: String(input.product.amountCents),
          currency: input.product.currency,
          merchant_order_id: merchantOrderId,
          items: [
            {
              name: input.product.displayName,
              amount_cents: String(input.product.amountCents),
              description: input.product.productKey,
              quantity: "1",
            },
          ],
        },
        orderSchema,
      );
      const integrationId =
        input.paymentMethod === "wallet"
          ? config.paymobWalletIntegrationId
          : config.paymobIntegrationId;
      const paymentKey = await postPaymobJson(
        egress,
        "/acceptance/payment_keys",
        {
          auth_token: auth.token,
          amount_cents: String(input.product.amountCents),
          expiration: 3600,
          order_id: order.id,
          billing_data: buildBillingData(input.customerEmail, input.walletPhone),
          currency: input.product.currency,
          integration_id: integrationId,
          extra: {
            user_id: input.userId,
            product_key: input.product.productKey,
            event_kind: input.product.eventKind,
            billing_period: input.product.billingPeriod,
          },
        },
        paymentKeySchema,
      );
      if (input.paymentMethod === "wallet") {
        const wallet = await postPaymobJson(
          egress,
          "/acceptance/payments/pay",
          {
            source: { identifier: input.walletPhone ?? "", subtype: "WALLET" },
            payment_token: paymentKey.token,
          },
          walletPaySchema,
        );
        return { id: String(order.id), url: assertPaymobCheckoutUrl(wallet.redirect_url) };
      }
      const iframeUrl = `https://${PAYMOB_HOST}/api/acceptance/iframes/${config.paymobIframeId}?payment_token=${encodeURIComponent(paymentKey.token)}`;
      return { id: String(order.id), url: assertPaymobCheckoutUrl(iframeUrl) };
    },
  };
}
