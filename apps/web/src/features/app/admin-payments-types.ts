import type { Locale } from "../i18n";

export type PaymentSessionStatus = "pending" | "manual_review" | "approved" | "rejected";
export type PaymentFilter = "all" | PaymentSessionStatus;
export type PaymentDecision = "approve" | "reject";

export interface AdminPaymentSession {
  readonly sessionId: string;
  readonly userEmail: string;
  readonly provider: string;
  readonly amountEgp: number;
  readonly status: PaymentSessionStatus;
  readonly receiptRef?: string | null;
  readonly createdAt: string;
}

export interface AdminPaymentsPageProps {
  readonly locale?: Locale;
  readonly initialSessions?: readonly AdminPaymentSession[];
}

export function buildPaymentsUrl(filter: PaymentFilter): string {
  return filter === "all"
    ? "/api/admin/payments"
    : `/api/admin/payments?status=${encodeURIComponent(filter)}`;
}

export function buildReviewUrl(sessionId: string): string {
  return `/api/admin/payments/${encodeURIComponent(sessionId)}/review`;
}
