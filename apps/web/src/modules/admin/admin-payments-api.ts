export type AdminPaymentFilter = "all" | "pending" | "approved" | "rejected";
export type AdminPaymentStatus = "pending" | "approved" | "rejected";

export interface AdminPaymentSessionDto {
  readonly id: string;
  readonly userId: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly receiptMimeType: string;
  readonly referenceNote: string;
  readonly status: AdminPaymentStatus;
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
}

export type AdminListResult =
  | { readonly ok: true; readonly sessions: readonly AdminPaymentSessionDto[] }
  | {
      readonly ok: false;
      readonly status: number;
      readonly reason: "forbidden" | "unauthorized" | "error";
    };

export type AdminReviewResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly status: number;
      readonly reason: "conflict" | "forbidden" | "unauthorized" | "invalid_note" | "error";
    };

function isValidSession(raw: unknown): raw is AdminPaymentSessionDto {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.planTier === "string" &&
    typeof r.billingPeriod === "string" &&
    typeof r.amountCents === "number" &&
    typeof r.currency === "string" &&
    (r.status === "pending" || r.status === "approved" || r.status === "rejected") &&
    typeof r.createdAt === "string"
  );
}

export async function listAdminPayments(
  filter: AdminPaymentFilter,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<AdminListResult> {
  const qs = filter === "all" ? "?limit=25" : `?status=${encodeURIComponent(filter)}&limit=25`;
  try {
    const res = await fetchImpl(`/api/admin/payments${qs}`, {
      credentials: "same-origin",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (res.status === 401) return { ok: false, status: 401, reason: "unauthorized" };
    if (res.status === 403) return { ok: false, status: 403, reason: "forbidden" };
    if (!res.ok) return { ok: false, status: res.status, reason: "error" };
    const json = (await res.json()) as { sessions?: unknown };
    const sessions = Array.isArray(json.sessions) ? json.sessions.filter(isValidSession) : [];
    return { ok: true, sessions };
  } catch {
    return { ok: false, status: 0, reason: "error" };
  }
}

export async function submitAdminPaymentReview(
  params: {
    readonly sessionId: string;
    readonly decision: "approve" | "reject";
    readonly reviewNote: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<AdminReviewResult> {
  const trimmed = params.reviewNote.trim();
  if (trimmed.length > 500) return { ok: false, status: 400, reason: "invalid_note" };
  const body = JSON.stringify({
    decision: params.decision,
    ...(trimmed.length > 0 ? { reviewNote: trimmed } : {}),
  });
  try {
    const res = await fetchImpl(
      `/api/admin/payments/${encodeURIComponent(params.sessionId)}/review`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body,
      },
    );
    if (res.ok) return { ok: true };
    if (res.status === 401) return { ok: false, status: 401, reason: "unauthorized" };
    if (res.status === 403) return { ok: false, status: 403, reason: "forbidden" };
    if (res.status === 409) return { ok: false, status: 409, reason: "conflict" };
    return { ok: false, status: res.status, reason: "error" };
  } catch {
    return { ok: false, status: 0, reason: "error" };
  }
}
