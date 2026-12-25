import type { AdminCopy } from "./admin-copy";
import type { AdminPaymentFilter, AdminReviewResult } from "./admin-payments-api";

export const ADMIN_QUEUE_FILTERS: readonly AdminPaymentFilter[] = [
  "pending",
  "approved",
  "rejected",
  "all",
];

export function adminFilterLabel(value: AdminPaymentFilter, copy: AdminCopy): string {
  if (value === "pending") return copy.filterPending;
  if (value === "approved") return copy.filterApproved;
  if (value === "rejected") return copy.filterRejected;
  return copy.filterAll;
}

export function adminReviewErrorMessage(
  reason: Extract<AdminReviewResult, { readonly ok: false }>["reason"],
  copy: AdminCopy,
): string {
  if (reason === "invalid_note") return copy.noteTooLongError;
  if (reason === "forbidden") return copy.forbiddenError;
  return copy.reviewError;
}

export function adminListErrorMessage(
  reason: "forbidden" | "unauthorized" | "error",
  copy: AdminCopy,
): string {
  return reason === "forbidden" ? copy.forbiddenError : copy.loadError;
}
