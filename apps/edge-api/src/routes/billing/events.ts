import type { SettleBillingWebhookInput } from "@muejam/db";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { utf8Decode } from "../../auth/crypto";
import { getBillingProduct } from "./catalog";

const metadataSchema = z
  .object({
    user_id: z.string().min(1).max(64),
    product_key: z.string().min(1).max(64),
    event_kind: z.enum(["topup_pack", "subscription_grant"]),
    billing_period: z.enum(["monthly", "annual"]),
  })
  .passthrough();

const checkoutSessionObjectSchema = z.object({
  mode: z.enum(["payment", "subscription"]),
  payment_status: z.string().min(1).max(64),
  amount_total: z.number().int().nonnegative(),
  currency: z.string().length(3),
  metadata: metadataSchema,
});

const chargeRefundedObjectSchema = z.object({
  amount: z.number().int().positive(),
  amount_refunded: z.number().int().nonnegative(),
  refunded: z.boolean(),
  currency: z.string().length(3),
  metadata: metadataSchema,
});

const stripeEventSchema = z.object({
  id: z.string().min(1).max(255),
  type: z.string().min(1).max(128),
  data: z.object({
    object: z.record(z.unknown()),
  }),
});

export type StripeEvent = z.infer<typeof stripeEventSchema>;

export type MapStripeEventResult =
  | { readonly kind: "ignore" }
  | { readonly kind: "invalid" }
  | { readonly kind: "settle"; readonly input: SettleBillingWebhookInput };

export function parseStripeEventBytes(rawBody: Uint8Array): StripeEvent | null {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(utf8Decode(rawBody));
  } catch {
    return null;
  }
  const parsed = stripeEventSchema.safeParse(parsedJson);
  return parsed.success ? parsed.data : null;
}

export function mapStripeEventToSettlement(event: StripeEvent): MapStripeEventResult {
  if (event.type === "checkout.session.completed") return mapCheckoutCompleted(event);
  if (event.type === "charge.refunded") return mapChargeRefunded(event);
  return { kind: "ignore" };
}

function mapCheckoutCompleted(event: StripeEvent): MapStripeEventResult {
  const parsed = checkoutSessionObjectSchema.safeParse(event.data.object);
  if (!parsed.success) return { kind: "invalid" };
  const session = parsed.data;
  if (session.payment_status !== "paid") return { kind: "ignore" };
  const product = getBillingProduct(session.metadata.product_key);
  if (
    product === null ||
    product.mode !== session.mode ||
    product.eventKind !== session.metadata.event_kind ||
    !isUuid(session.metadata.user_id)
  ) {
    return { kind: "invalid" };
  }
  return {
    kind: "settle",
    input: {
      userId: session.metadata.user_id,
      provider: "stripe",
      providerTxId: event.id,
      eventKind: product.eventKind,
      expectedAmountCents: product.amountCents,
      actualAmountCents: session.amount_total,
      expectedCurrency: product.currency,
      actualCurrency: session.currency.toUpperCase(),
      expectedPeriod: product.billingPeriod,
      actualPeriod: session.metadata.billing_period,
      creditGrant: product.creditGrant,
      metadata: safeEventMetadata(event, product.productKey),
    },
  };
}

function mapChargeRefunded(event: StripeEvent): MapStripeEventResult {
  const parsed = chargeRefundedObjectSchema.safeParse(event.data.object);
  if (!parsed.success) return { kind: "invalid" };
  const charge = parsed.data;
  if (charge.refunded !== true || charge.amount_refunded !== charge.amount) {
    return { kind: "ignore" };
  }
  const product = getBillingProduct(charge.metadata.product_key);
  if (
    product === null ||
    product.eventKind !== charge.metadata.event_kind ||
    !isUuid(charge.metadata.user_id)
  ) {
    return { kind: "invalid" };
  }
  return {
    kind: "settle",
    input: {
      userId: charge.metadata.user_id,
      provider: "stripe",
      providerTxId: event.id,
      eventKind: "refund",
      expectedAmountCents: product.amountCents,
      actualAmountCents: charge.amount,
      expectedCurrency: product.currency,
      actualCurrency: charge.currency.toUpperCase(),
      expectedPeriod: product.billingPeriod,
      actualPeriod: charge.metadata.billing_period,
      creditGrant: product.creditGrant,
      metadata: safeEventMetadata(event, product.productKey),
    },
  };
}

function safeEventMetadata(
  event: StripeEvent,
  productKey: string,
): Readonly<Record<string, unknown>> {
  return {
    stripe_event_id: event.id,
    stripe_event_type: event.type,
    product_key: productKey,
  };
}
