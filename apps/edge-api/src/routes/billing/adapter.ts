import { z } from "zod";
import { utf8Decode } from "../../auth/crypto";
import { createEgressClient, type EgressClient, type EgressFetchFn } from "../../egress";
import { createHostAllowlist } from "../../egress/url-policy";
import type { BillingProduct } from "./catalog";

export const STRIPE_CHECKOUT_HOST = "checkout.stripe.com";
const STRIPE_API_URL = "https://api.stripe.com/v1/checkout/sessions";
const STRIPE_EGRESS_HOSTS = createHostAllowlist(["api.stripe.com"]);
const STRIPE_RESPONSE_MAX_BYTES = 64 * 1024;
const STRIPE_REQUEST_TIMEOUT_MS = 10_000;
const STRIPE_SESSION_ID_PATTERN = /^cs_[A-Za-z0-9_]+$/;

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

export interface StripeBillingAdapterOptions {
  readonly secretKey: string;
  readonly egress?: EgressClient;
  readonly fetchFn?: EgressFetchFn;
}

const stripeSessionSchema = z.object({
  id: z.string().regex(STRIPE_SESSION_ID_PATTERN),
  url: z.string().min(1).max(2_048),
});

export function createStripeBillingAdapter(options: StripeBillingAdapterOptions): IBillingAdapter {
  if (options.secretKey.trim().length === 0) {
    throw new BillingProviderError("provider_unavailable", "Stripe secret key is missing.");
  }
  const egress =
    options.egress ??
    createEgressClient({
      allowedHosts: STRIPE_EGRESS_HOSTS,
      ...(options.fetchFn !== undefined ? { fetchFn: options.fetchFn } : {}),
    });
  return {
    async createCheckoutSession(input) {
      return requestStripeCheckoutSession(egress, options.secretKey, input);
    },
  };
}

async function requestStripeCheckoutSession(
  egress: EgressClient,
  secretKey: string,
  input: CheckoutSessionRequest,
): Promise<CheckoutSession> {
  let responseBytes: Uint8Array;
  try {
    const response = await egress.fetch(
      STRIPE_API_URL,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${secretKey}`,
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: buildStripeCheckoutForm(input),
      },
      {
        allowedMimeTypes: new Set(["application/json"]),
        maxResponseBytes: STRIPE_RESPONSE_MAX_BYTES,
        timeoutMs: STRIPE_REQUEST_TIMEOUT_MS,
      },
    );
    responseBytes = response.bytes;
  } catch {
    throw new BillingProviderError("provider_unavailable", "Billing provider is unavailable.");
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(utf8Decode(responseBytes));
  } catch {
    throw new BillingProviderError(
      "invalid_provider_response",
      "Billing provider response is invalid.",
    );
  }
  const parsed = stripeSessionSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new BillingProviderError(
      "invalid_provider_response",
      "Billing provider response is invalid.",
    );
  }
  return { id: parsed.data.id, url: assertStripeCheckoutUrl(parsed.data.url) };
}

export function buildStripeCheckoutForm(input: CheckoutSessionRequest): string {
  const { product, userId } = input;
  const form = new URLSearchParams({
    mode: product.mode,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: userId,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": product.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(product.amountCents),
    "line_items[0][price_data][product_data][name]": product.displayName,
  });
  if (product.mode === "subscription") {
    form.set(
      "line_items[0][price_data][recurring][interval]",
      product.billingPeriod === "annual" ? "year" : "month",
    );
  }
  appendMetadata(form, "metadata", userId, product);
  const metadataPrefix =
    product.mode === "subscription"
      ? "subscription_data[metadata]"
      : "payment_intent_data[metadata]";
  appendMetadata(form, metadataPrefix, userId, product);
  return form.toString();
}

function appendMetadata(
  form: URLSearchParams,
  prefix: string,
  userId: string,
  product: BillingProduct,
): void {
  form.set(`${prefix}[user_id]`, userId);
  form.set(`${prefix}[product_key]`, product.productKey);
  form.set(`${prefix}[event_kind]`, product.eventKind);
  form.set(`${prefix}[billing_period]`, product.billingPeriod);
}

export function assertStripeCheckoutUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BillingProviderError("invalid_provider_response", "Stripe Checkout URL is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== STRIPE_CHECKOUT_HOST ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new BillingProviderError(
      "invalid_provider_response",
      "Stripe Checkout URL is not trusted.",
    );
  }
  return url.href;
}
