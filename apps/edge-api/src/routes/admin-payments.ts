import {
  adminAuditLog,
  adminRoles,
  type ILedgerSqlExecutor,
  LedgerValidationError,
  type MuejamDatabase,
  settleBillingWebhook,
} from "@muejam/db";
import { and, eq, isNull } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { type AccessTokenClaims, isUuid } from "../auth/access-token";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import { checkBetterAuthCsrf } from "./auth-compat";
import {
  type IManualPaymentRepository,
  type ManualPaymentSessionRecord,
  type ManualPaymentStatus,
  resolveManualPaymentProduct,
} from "./billing/manual-payments";

export type AdminRole = "super_admin" | "payment_reviewer";

export interface AdminRoleRecord {
  readonly userId: string;
  readonly role: AdminRole;
  readonly revokedAt: string | null;
}

export interface IAdminRoleRepository {
  findActiveRole(userId: string): Promise<AdminRoleRecord | null>;
}

export interface AdminAuditEntryInput {
  readonly actorUserId: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly metadataJson: Readonly<Record<string, unknown>>;
}

export interface AdminAuditEntryRecord extends AdminAuditEntryInput {
  readonly id: string;
  readonly createdAt: string;
}

export interface IAdminAuditRepository {
  record(input: AdminAuditEntryInput): Promise<AdminAuditEntryRecord>;
}

export interface AdminPaymentHandlerDeps {
  readonly adminRoles: IAdminRoleRepository;
  readonly auditLog: IAdminAuditRepository;
  readonly manualPayments: IManualPaymentRepository;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly isMfaVerified: (userId: string, sessionId: string) => boolean | Promise<boolean>;
  readonly appOrigin: string;
  readonly nowFn?: () => number;
}

const ALLOWED_ADMIN_ROLES = new Set<string>(["super_admin", "payment_reviewer"]);
const ALLOWED_STATUS_FILTERS = new Set<string>(["pending", "approved", "rejected"]);

const reviewBodySchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reviewNote: z.string().trim().max(500).optional(),
  })
  .strict();

interface VerifiedAdminContext {
  readonly userId: string;
  readonly sessionId: string;
  readonly role: AdminRole;
}

async function requireAdminWithMfa(
  c: Context<EdgeEnv>,
  deps: AdminPaymentHandlerDeps,
): Promise<VerifiedAdminContext | Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  const userId = getOwnerId(c);
  const auth = c.get("auth") as AccessTokenClaims | undefined;
  if (auth === undefined || auth.sub !== userId || !isUuid(auth.sid)) {
    return jsonError(401, "unauthorized", "Authentication required.");
  }
  const roleRecord = await deps.adminRoles.findActiveRole(userId);
  if (
    roleRecord === null ||
    roleRecord.revokedAt !== null ||
    !ALLOWED_ADMIN_ROLES.has(roleRecord.role)
  ) {
    return jsonError(403, "admin_role_required", "Active payment reviewer admin role required.");
  }
  const mfaVerified = await deps.isMfaVerified(userId, auth.sid);
  if (mfaVerified !== true) {
    return jsonError(
      403,
      "mfa_verification_required",
      "Verified MFA session is required for admin payment actions.",
    );
  }
  return { userId, sessionId: auth.sid, role: roleRecord.role };
}

function parseListStatus(raw: string | undefined): ManualPaymentStatus | undefined | Response {
  if (raw === undefined || raw.trim().length === 0) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!ALLOWED_STATUS_FILTERS.has(trimmed)) {
    return jsonError(
      400,
      "invalid_status",
      "Status filter must be pending, approved, or rejected.",
    );
  }
  return trimmed as ManualPaymentStatus;
}

function parseListLimit(raw: string | undefined): number {
  const parsed = Number(raw ?? "25");
  return Number.isSafeInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : 25;
}

function parseReviewBody(c: Context<EdgeEnv>): z.infer<typeof reviewBodySchema> | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = reviewBodySchema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Review request body is invalid.");
}

async function handleListManualPayments(
  c: Context<EdgeEnv>,
  deps: AdminPaymentHandlerDeps,
): Promise<Response> {
  const admin = await requireAdminWithMfa(c, deps);
  if (admin instanceof Response) return admin;
  const status = parseListStatus(c.req.query("status"));
  if (status instanceof Response) return status;
  const limit = parseListLimit(c.req.query("limit"));
  const sessions = await deps.manualPayments.list({
    ...(status !== undefined ? { status } : {}),
    limit,
  });
  return jsonResponse(200, { sessions });
}

async function approveManualSession(
  admin: VerifiedAdminContext,
  session: ManualPaymentSessionRecord,
  reviewNote: string | null,
  deps: AdminPaymentHandlerDeps,
): Promise<Response> {
  const product = resolveManualPaymentProduct(session.planTier, session.billingPeriod);
  if (product === null) return jsonError(400, "unknown_product", "Unknown billing product.");
  // Claim the pending row atomically before settling so concurrent approve/reject never races.
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const updated = await deps.manualPayments.markReviewed({
    sessionId: session.id,
    status: "approved",
    reviewedBy: admin.userId,
    reviewNote,
    reviewedAtMs: nowMs,
  });
  if (updated === null) {
    return jsonError(409, "already_reviewed", "Manual payment session was already reviewed.");
  }
  let settlement: Awaited<ReturnType<typeof settleBillingWebhook>>;
  try {
    settlement = await settleBillingWebhook(deps.ledgerExecutor, {
      userId: session.userId,
      provider: "manual_payment",
      providerTxId: `manual:${session.id}`,
      eventKind: product.eventKind,
      expectedAmountCents: product.amountCents,
      actualAmountCents: session.amountCents,
      expectedCurrency: product.currency,
      actualCurrency: session.currency.toUpperCase(),
      expectedPeriod: product.billingPeriod,
      actualPeriod: product.billingPeriod,
      creditGrant: product.creditGrant,
      metadata: {
        manual_session_id: session.id,
        reviewed_by: admin.userId,
        plan_tier: session.planTier,
        billing_period: session.billingPeriod,
      },
    });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return jsonError(400, "invalid_settlement_input", "Settlement input is invalid.");
    }
    throw error;
  }
  if (!settlement.ok) {
    return jsonError(409, "settlement_rejected", "Manual payment settlement was rejected.");
  }
  await deps.auditLog.record({
    actorUserId: admin.userId,
    action: "manual_payment_approved",
    targetType: "manual_payment_session",
    targetId: session.id,
    metadataJson: {
      userId: session.userId,
      planTier: session.planTier,
      billingPeriod: session.billingPeriod,
      amountCents: session.amountCents,
      currency: session.currency,
      ledgerId: settlement.ledgerId,
      creditsApplied: settlement.creditsApplied,
      reviewNote,
    },
  });
  return jsonResponse(200, {
    session: updated,
    settlement: {
      ledgerId: settlement.ledgerId,
      availableAfter: settlement.availableAfter,
      creditsApplied: settlement.creditsApplied,
      idempotentReplay: settlement.idempotentReplay,
    },
  });
}

async function rejectManualSession(
  admin: VerifiedAdminContext,
  session: ManualPaymentSessionRecord,
  reviewNote: string | null,
  deps: AdminPaymentHandlerDeps,
): Promise<Response> {
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const updated = await deps.manualPayments.markReviewed({
    sessionId: session.id,
    status: "rejected",
    reviewedBy: admin.userId,
    reviewNote,
    reviewedAtMs: nowMs,
  });
  if (updated === null) {
    return jsonError(409, "already_reviewed", "Manual payment session was already reviewed.");
  }
  await deps.auditLog.record({
    actorUserId: admin.userId,
    action: "manual_payment_rejected",
    targetType: "manual_payment_session",
    targetId: session.id,
    metadataJson: {
      userId: session.userId,
      planTier: session.planTier,
      billingPeriod: session.billingPeriod,
      amountCents: session.amountCents,
      currency: session.currency,
      reviewNote,
    },
  });
  return jsonResponse(200, { session: updated });
}

async function handleReviewManualPayment(
  c: Context<EdgeEnv>,
  deps: AdminPaymentHandlerDeps,
): Promise<Response> {
  const admin = await requireAdminWithMfa(c, deps);
  if (admin instanceof Response) return admin;
  const sessionId = c.req.param("sessionId") ?? "";
  if (!isUuid(sessionId)) return jsonError(404, "not_found", "Manual payment session not found.");
  const body = parseReviewBody(c);
  if (body instanceof Response) return body;
  const session = await deps.manualPayments.findById(sessionId);
  if (session === null) return jsonError(404, "not_found", "Manual payment session not found.");
  if (session.status !== "pending") {
    return jsonError(409, "already_reviewed", "Manual payment session was already reviewed.");
  }
  const reviewNote = body.reviewNote ?? null;
  return body.decision === "approve"
    ? approveManualSession(admin, session, reviewNote, deps)
    : rejectManualSession(admin, session, reviewNote, deps);
}

/** Drizzle-backed repository for active `admin_roles` lookup. */
export function createDrizzleAdminRoleRepository(db: MuejamDatabase): IAdminRoleRepository {
  return {
    async findActiveRole(userId) {
      const rows = await db
        .select()
        .from(adminRoles)
        .where(and(eq(adminRoles.userId, userId), isNull(adminRoles.revokedAt)))
        .limit(1);
      const row = rows[0];
      if (row === undefined || !ALLOWED_ADMIN_ROLES.has(row.role)) return null;
      return {
        userId: row.userId,
        role: row.role as AdminRole,
        revokedAt: row.revokedAt !== null ? row.revokedAt.toISOString() : null,
      };
    },
  };
}

/** Drizzle-backed immutable append-only repository for `admin_audit_log`. */
export function createDrizzleAdminAuditRepository(db: MuejamDatabase): IAdminAuditRepository {
  return {
    async record(input) {
      const rows = await db
        .insert(adminAuditLog)
        .values({
          actorUserId: input.actorUserId,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId,
          metadataJson: input.metadataJson,
        })
        .returning();
      const first = rows[0];
      if (first === undefined) throw new Error("Failed to insert admin audit log row.");
      return {
        id: first.id,
        actorUserId: first.actorUserId,
        action: first.action,
        targetType: first.targetType,
        targetId: first.targetId,
        metadataJson: (first.metadataJson ?? {}) as Readonly<Record<string, unknown>>,
        createdAt: first.createdAt.toISOString(),
      };
    },
  };
}

/** Registers fail-closed RBAC + MFA admin payment review routes. */
export function registerAdminPaymentRoutes(
  app: Hono<EdgeEnv>,
  deps: AdminPaymentHandlerDeps,
): void {
  app.get("/api/admin/payments", (c) => handleListManualPayments(c, deps));
  app.post("/api/admin/payments/:sessionId/review", (c) => handleReviewManualPayment(c, deps));
}
