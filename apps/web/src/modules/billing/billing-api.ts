import {
  type BillingProductSpec,
  MAX_API_JSON_BODY_BYTES,
  MAX_MANUAL_RECEIPT_JSON_RAW_BYTES,
  type SubscriptionSummaryDto,
  utf8ByteLength,
} from "./billing-catalog";

export interface BillingWalletDto {
  readonly available: number;
  readonly reserved: number;
  readonly currency: string;
  readonly planTier: string;
}

export interface BillingLimitsDto {
  readonly planTier: string;
  readonly freeRunsUsedThisMonth: number;
  readonly freeRunsLimit: number;
  readonly availableCredits: number;
}

export interface BillingPaymentRowDto {
  readonly id: string;
  readonly provider: string;
  readonly providerTxId: string;
  readonly status: string;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly deltaCredits: number;
  readonly createdAt: string;
}

export interface BillingManualSessionRowDto {
  readonly id: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly status: "pending" | "approved" | "rejected";
  readonly referenceNote: string;
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
}

export interface BillingSnapshot {
  readonly subscription: SubscriptionSummaryDto | null;
  readonly subscriptionOk: boolean;
  readonly wallet: BillingWalletDto | null;
  readonly limits: BillingLimitsDto | null;
  readonly payments: readonly BillingPaymentRowDto[] | null;
  readonly manualSessions: readonly BillingManualSessionRowDto[] | null;
}

export type ManualReceiptValidation =
  | { readonly ok: true; readonly mimeType: "image/png" | "image/webp" }
  | { readonly ok: false; readonly reason: "invalid_type" | "empty" | "too_large" };

export function validateManualReceiptFile(file: {
  readonly type: string;
  readonly size: number;
}): ManualReceiptValidation {
  const mime = file.type.trim().toLowerCase();
  if (mime !== "image/png" && mime !== "image/webp") {
    return { ok: false, reason: "invalid_type" };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: "empty" };
  }
  if (file.size > MAX_MANUAL_RECEIPT_JSON_RAW_BYTES) {
    return { ok: false, reason: "too_large" };
  }
  return { ok: true, mimeType: mime };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseSubscription(raw: unknown): SubscriptionSummaryDto | null {
  const root = asRecord(raw);
  const sub = root ? asRecord(root.subscription) : null;
  if (
    sub === null ||
    typeof sub.id !== "string" ||
    typeof sub.planTier !== "string" ||
    typeof sub.billingPeriod !== "string" ||
    typeof sub.status !== "string" ||
    typeof sub.amountCents !== "number" ||
    typeof sub.currency !== "string" ||
    typeof sub.monthlyCreditGrant !== "number" ||
    typeof sub.currentPeriodEnd !== "string"
  ) {
    return null;
  }
  return sub as unknown as SubscriptionSummaryDto;
}

function parseWallet(raw: unknown): BillingWalletDto | null {
  const obj = asRecord(raw);
  if (
    obj === null ||
    typeof obj.available !== "number" ||
    typeof obj.reserved !== "number" ||
    typeof obj.currency !== "string" ||
    typeof obj.planTier !== "string"
  ) {
    return null;
  }
  return {
    available: obj.available,
    reserved: obj.reserved,
    currency: obj.currency,
    planTier: obj.planTier,
  };
}

function parseLimits(raw: unknown): BillingLimitsDto | null {
  const obj = asRecord(raw);
  if (
    obj === null ||
    (typeof obj.planTier !== "number" && typeof obj.planTier !== "string") ||
    typeof obj.freeRunsUsedThisMonth !== "number" ||
    typeof obj.freeRunsLimit !== "number" ||
    typeof obj.availableCredits !== "number"
  ) {
    return null;
  }
  return {
    planTier: String(obj.planTier),
    freeRunsUsedThisMonth: obj.freeRunsUsedThisMonth,
    freeRunsLimit: obj.freeRunsLimit,
    availableCredits: obj.availableCredits,
  };
}

function isValidPaymentRow(raw: unknown): raw is BillingPaymentRowDto {
  const r = asRecord(raw);
  return (
    r !== null &&
    typeof r.id === "string" &&
    typeof r.provider === "string" &&
    typeof r.providerTxId === "string" &&
    typeof r.status === "string" &&
    (r.amountCents === null || typeof r.amountCents === "number") &&
    (r.currency === null || typeof r.currency === "string") &&
    typeof r.deltaCredits === "number" &&
    typeof r.createdAt === "string"
  );
}

function isValidManualSessionRow(raw: unknown): raw is BillingManualSessionRowDto {
  const r = asRecord(raw);
  return (
    r !== null &&
    typeof r.id === "string" &&
    typeof r.planTier === "string" &&
    typeof r.billingPeriod === "string" &&
    typeof r.amountCents === "number" &&
    typeof r.currency === "string" &&
    (r.status === "pending" || r.status === "approved" || r.status === "rejected") &&
    typeof r.referenceNote === "string" &&
    (r.reviewNote === null || typeof r.reviewNote === "string") &&
    (r.reviewedAt === null || typeof r.reviewedAt === "string") &&
    typeof r.createdAt === "string"
  );
}

function parsePayments(raw: unknown): {
  readonly payments: readonly BillingPaymentRowDto[];
  readonly manualSessions: readonly BillingManualSessionRowDto[];
} | null {
  const obj = asRecord(raw);
  if (obj === null || !Array.isArray(obj.payments) || !Array.isArray(obj.manualSessions)) {
    return null;
  }
  return {
    payments: obj.payments.filter(isValidPaymentRow),
    manualSessions: obj.manualSessions.filter(isValidManualSessionRow),
  };
}

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  const res = await fetchImpl(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchSubscriptionStatus(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<
  | { readonly ok: true; readonly subscription: SubscriptionSummaryDto | null }
  | { readonly ok: false }
> {
  try {
    const json = await fetchJson("/api/user/subscription", fetchImpl, signal);
    return { ok: true, subscription: parseSubscription(json) };
  } catch {
    return { ok: false };
  }
}

export async function fetchBillingSnapshot(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<BillingSnapshot> {
  const [subRes, walletRes, limitsRes, payRes] = await Promise.allSettled([
    fetchJson("/api/user/subscription", fetchImpl, signal),
    fetchJson("/api/user/shared-wallet", fetchImpl, signal),
    fetchJson("/api/user/limits", fetchImpl, signal),
    fetchJson("/api/user/payments", fetchImpl, signal),
  ]);
  const paymentsParsed = payRes.status === "fulfilled" ? parsePayments(payRes.value) : null;
  return {
    subscription: subRes.status === "fulfilled" ? parseSubscription(subRes.value) : null,
    subscriptionOk: subRes.status === "fulfilled",
    wallet: walletRes.status === "fulfilled" ? parseWallet(walletRes.value) : null,
    limits: limitsRes.status === "fulfilled" ? parseLimits(limitsRes.value) : null,
    payments: paymentsParsed?.payments ?? null,
    manualSessions: paymentsParsed?.manualSessions ?? null,
  };
}

export function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface SubmitManualResult {
  readonly ok: boolean;
  readonly status: number;
  readonly reason?:
    | "topup_not_supported"
    | "invalid_type"
    | "empty"
    | "too_large"
    | "note_too_long"
    | "payload_too_large"
    | "network";
}

/**
 * Submits a manual bank-transfer receipt strictly as **JSON base64** so Arabic/Unicode
 * `referenceNote` values never trigger Latin-1 `fetch()` header crashes.
 */
export async function submitManualPayment(
  params: {
    readonly product: BillingProductSpec;
    readonly file: File;
    readonly referenceNote: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<SubmitManualResult> {
  if (
    !params.product.supportsManualReceipt ||
    params.product.planTier === null ||
    params.product.billingPeriod === null
  ) {
    return { ok: false, status: 400, reason: "topup_not_supported" };
  }
  const trimmedNote = params.referenceNote.trim();
  if (trimmedNote.length > 500) return { ok: false, status: 400, reason: "note_too_long" };
  const fileCheck = validateManualReceiptFile(params.file);
  if (!fileCheck.ok) {
    return {
      ok: false,
      status: fileCheck.reason === "too_large" ? 413 : 400,
      reason: fileCheck.reason,
    };
  }
  const bytes = new Uint8Array(await params.file.arrayBuffer());
  const body = JSON.stringify({
    planTier: params.product.planTier,
    billingPeriod: params.product.billingPeriod,
    amountCents: params.product.amountCents,
    currency: params.product.currency,
    referenceNote: trimmedNote,
    receiptMimeType: fileCheck.mimeType,
    receiptBase64: encodeBytesToBase64(bytes),
  });
  if (utf8ByteLength(body) > MAX_API_JSON_BODY_BYTES) {
    return { ok: false, status: 413, reason: "payload_too_large" };
  }
  try {
    const res = await fetchImpl("/api/payments/manual", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body,
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0, reason: "network" };
  }
}
