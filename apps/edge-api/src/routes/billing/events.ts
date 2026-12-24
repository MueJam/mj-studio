import type { SettleBillingWebhookInput } from "@muejam/db";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { utf8Decode } from "../../auth/crypto";
import { getBillingProduct } from "./catalog";

const paymobCallbackSchema = z.object({
  type: z.string().min(1).max(64),
  obj: z.record(z.unknown()),
});

const txObjSchema = z
  .object({
    id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
    amount_cents: z.number().int().nonnegative(),
    currency: z.string().length(3),
    success: z.boolean(),
    pending: z.boolean(),
    is_voided: z.boolean(),
    is_refunded: z.boolean(),
    error_occured: z.boolean(),
    order: z
      .object({
        id: z.union([z.number().int().positive(), z.string().min(1)]),
        merchant_order_id: z.string().optional().nullable(),
      })
      .passthrough(),
    payment_key_claims: z
      .object({
        extra: z
          .object({
            user_id: z.string().min(1).max(64).optional(),
            product_key: z.string().min(1).max(64).optional(),
            event_kind: z.enum(["topup_pack", "subscription_grant"]).optional(),
            billing_period: z.enum(["monthly", "annual"]).optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type PaymobCallbackEvent = z.infer<typeof paymobCallbackSchema>;

export type MapPaymobEventResult =
  | { readonly kind: "ignore" }
  | { readonly kind: "invalid" }
  | { readonly kind: "settle"; readonly input: SettleBillingWebhookInput };

export function parsePaymobCallbackBytes(rawBody: Uint8Array): PaymobCallbackEvent | null {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(utf8Decode(rawBody));
  } catch {
    return null;
  }
  const parsed = paymobCallbackSchema.safeParse(parsedJson);
  return parsed.success ? parsed.data : null;
}

function parseMerchantOrderFallback(
  raw: string | null | undefined,
): { readonly userId: string; readonly productKey: string } | null {
  if (typeof raw !== "string") return null;
  const parts = raw.split("|");
  if (parts.length < 3 || parts[0] !== "mjs") return null;
  const userId = parts[1] ?? "";
  const productKey = parts[2] ?? "";
  if (!isUuid(userId) || productKey.length === 0) return null;
  return { userId, productKey };
}

function safePaymobMetadata(
  txId: string,
  orderId: string,
  productKey: string,
): Readonly<Record<string, unknown>> {
  // Never store PAN, phone, email, billing_data, or HMAC preimage.
  return {
    paymob_tx_id: txId,
    paymob_order_id: orderId,
    product_key: productKey,
  };
}

function resolveSettlementKind(tx: z.infer<typeof txObjSchema>): "refund" | "paid" | "ignore" {
  if (tx.is_refunded) return "refund";
  const isPaid = tx.success && !tx.pending && !tx.is_voided && !tx.error_occured;
  return isPaid ? "paid" : "ignore";
}

function buildSettlementInput(
  tx: z.infer<typeof txObjSchema>,
  settlementKind: "refund" | "paid",
): SettleBillingWebhookInput | null {
  const extra = tx.payment_key_claims?.extra;
  const fallback = parseMerchantOrderFallback(tx.order.merchant_order_id);
  const userId = extra?.user_id ?? fallback?.userId ?? "";
  const productKey = extra?.product_key ?? fallback?.productKey ?? "";
  const product = getBillingProduct(productKey);
  if (product === null || !isUuid(userId)) return null;
  if (extra?.event_kind !== undefined && extra.event_kind !== product.eventKind) return null;
  const txId = String(tx.id);
  const isRefund = settlementKind === "refund";
  return {
    userId,
    provider: "paymob",
    providerTxId: isRefund ? `refund:${txId}` : txId,
    eventKind: isRefund ? "refund" : product.eventKind,
    expectedAmountCents: product.amountCents,
    actualAmountCents: tx.amount_cents,
    expectedCurrency: product.currency,
    actualCurrency: tx.currency.toUpperCase(),
    expectedPeriod: product.billingPeriod,
    actualPeriod: extra?.billing_period ?? product.billingPeriod,
    creditGrant: product.creditGrant,
    metadata: safePaymobMetadata(txId, String(tx.order.id), product.productKey),
  };
}

export function mapPaymobEventToSettlement(event: PaymobCallbackEvent): MapPaymobEventResult {
  if (event.type !== "TRANSACTION") return { kind: "ignore" };
  const parsed = txObjSchema.safeParse(event.obj);
  if (!parsed.success) return { kind: "invalid" };
  const settlementKind = resolveSettlementKind(parsed.data);
  if (settlementKind === "ignore") return { kind: "ignore" };
  const input = buildSettlementInput(parsed.data, settlementKind);
  return input === null ? { kind: "invalid" } : { kind: "settle", input };
}
