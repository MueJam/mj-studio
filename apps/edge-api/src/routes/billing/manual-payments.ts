import { type MuejamDatabase, manualPaymentSessions } from "@muejam/db";
import { and, desc, eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import { MAX_LOGO_BYTES, validateLogoImageBytes } from "../brand-kits/image-magic";
import { normalizeMimeEssence } from "../media/schemas";
import type { IObjectStorageAdapter } from "../media/wasabi-adapter";
import { type BillingProduct, getBillingProduct } from "./catalog";

export const MAX_MANUAL_RECEIPT_BYTES = MAX_LOGO_BYTES;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export type ManualPaymentStatus = "pending" | "approved" | "rejected";
export type ManualPaymentPlanTier = "creator" | "pro" | "studio";
export type ManualPaymentBillingPeriod = "monthly" | "annual";

export interface ManualPaymentSessionRecord {
  readonly id: string;
  readonly userId: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly receiptR2Key: string;
  readonly receiptMimeType: string;
  readonly referenceNote: string;
  readonly status: ManualPaymentStatus;
  readonly reviewedBy: string | null;
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateManualPaymentInput {
  readonly id: string;
  readonly userId: string;
  readonly planTier: ManualPaymentPlanTier;
  readonly billingPeriod: ManualPaymentBillingPeriod;
  readonly amountCents: number;
  readonly currency: string;
  readonly receiptR2Key: string;
  readonly receiptMimeType: "image/png" | "image/webp";
  readonly referenceNote: string;
}

export interface MarkManualPaymentReviewedInput {
  readonly sessionId: string;
  readonly status: "approved" | "rejected";
  readonly reviewedBy: string;
  readonly reviewNote: string | null;
  readonly reviewedAtMs: number;
}

export interface IManualPaymentRepository {
  create(input: CreateManualPaymentInput): Promise<ManualPaymentSessionRecord>;
  findById(sessionId: string): Promise<ManualPaymentSessionRecord | null>;
  list(options: {
    readonly status?: ManualPaymentStatus;
    readonly limit: number;
  }): Promise<readonly ManualPaymentSessionRecord[]>;
  listByUser(userId: string, limit: number): Promise<readonly ManualPaymentSessionRecord[]>;
  markReviewed(input: MarkManualPaymentReviewedInput): Promise<ManualPaymentSessionRecord | null>;
}

export interface ManualPaymentHandlerDeps {
  readonly repo: IManualPaymentRepository;
  readonly storage: IObjectStorageAdapter;
  readonly nowFn?: () => number;
}

const manualPaymentJsonSchema = z
  .object({
    planTier: z.enum(["creator", "pro", "studio"]),
    billingPeriod: z.enum(["monthly", "annual"]),
    amountCents: z.number().int().positive(),
    currency: z.string().trim().length(3),
    referenceNote: z.string().trim().max(500).default(""),
    receiptBase64: z.string().min(1).max(360_000),
    receiptMimeType: z.string().min(1).max(128),
  })
  .strict();

const binaryHeaderSchema = z
  .object({
    planTier: z.enum(["creator", "pro", "studio"]),
    billingPeriod: z.enum(["monthly", "annual"]),
    amountCents: z.number().int().positive(),
    currency: z.string().trim().length(3),
    referenceNote: z.string().trim().max(500),
  })
  .strict();

interface ParsedManualRequest {
  readonly planTier: ManualPaymentPlanTier;
  readonly billingPeriod: ManualPaymentBillingPeriod;
  readonly amountCents: number;
  readonly currency: string;
  readonly referenceNote: string;
  readonly receiptMimeType: string;
  readonly receiptBytes: Uint8Array;
}

/** Resolves server-authoritative billing product for manual payment `(planTier, billingPeriod)`. */
export function resolveManualPaymentProduct(
  planTier: string,
  billingPeriod: string,
): BillingProduct | null {
  return getBillingProduct(`${planTier}_${billingPeriod}`);
}

/** Builds strictly tenant-scoped receipt storage key (`manual-receipts/<ownerId>/<sessionId>.<ext>`). */
export function buildManualReceiptKey(
  ownerId: string,
  sessionId: string,
  ext: "png" | "webp",
): string {
  if (!isUuid(ownerId) || !isUuid(sessionId)) {
    throw new Error("Invalid ownerId or sessionId for manual payment receipt key.");
  }
  return `manual-receipts/${ownerId.toLowerCase()}/${sessionId.toLowerCase()}.${ext}`;
}

function decodeBase64Strict(raw: string): Uint8Array | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length % 4 !== 0 || !BASE64_PATTERN.test(trimmed)) {
    return null;
  }
  let binary: string;
  try {
    binary = atob(trimmed);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function isAllowedReceiptMime(rawMime: string): boolean {
  const normalized = normalizeMimeEssence(rawMime);
  return normalized === "image/png" || normalized === "image/webp";
}

function parseJsonSubmission(c: Context<EdgeEnv>): ParsedManualRequest | Response {
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = manualPaymentJsonSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Manual payment request body is invalid.");
  }
  if (!isAllowedReceiptMime(parsed.data.receiptMimeType)) {
    return jsonError(
      415,
      "unsupported_media_type",
      "Payment receipts must be image/png or image/webp.",
    );
  }
  const receiptBytes = decodeBase64Strict(parsed.data.receiptBase64);
  if (receiptBytes === null) {
    return jsonError(400, "invalid_receipt", "Receipt base64 payload is invalid.");
  }
  return {
    planTier: parsed.data.planTier,
    billingPeriod: parsed.data.billingPeriod,
    amountCents: parsed.data.amountCents,
    currency: parsed.data.currency.toUpperCase(),
    referenceNote: parsed.data.referenceNote,
    receiptMimeType: normalizeMimeEssence(parsed.data.receiptMimeType),
    receiptBytes,
  };
}

function parseBinarySubmission(
  c: Context<EdgeEnv>,
  contentType: string,
): ParsedManualRequest | Response {
  if (!isAllowedReceiptMime(contentType)) {
    return jsonError(
      415,
      "unsupported_media_type",
      "Payment receipts must be image/png or image/webp.",
    );
  }
  const rawAmount = Number(c.req.header("x-amount-cents") ?? "");
  const parsed = binaryHeaderSchema.safeParse({
    planTier: c.req.header("x-plan-tier"),
    billingPeriod: c.req.header("x-billing-period"),
    amountCents: Number.isSafeInteger(rawAmount) ? rawAmount : -1,
    currency: c.req.header("x-currency") ?? "",
    referenceNote: c.req.header("x-reference-note") ?? "",
  });
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Manual payment metadata headers are invalid.");
  }
  return {
    ...parsed.data,
    currency: parsed.data.currency.toUpperCase(),
    receiptMimeType: normalizeMimeEssence(contentType),
    receiptBytes: getValidatedBodyBytes(c),
  };
}

function parseManualSubmission(c: Context<EdgeEnv>): ParsedManualRequest | Response {
  const contentType = c.req.header("content-type") ?? "";
  if (isJsonContentType(contentType)) return parseJsonSubmission(c);
  return parseBinarySubmission(c, contentType);
}

async function bestEffortDelete(storage: IObjectStorageAdapter, key: string): Promise<void> {
  try {
    await storage.deleteObject(key);
  } catch {
    // Cleanup errors must not mask primary HTTP responses.
  }
}

async function handleSubmitManualPayment(
  c: Context<EdgeEnv>,
  deps: ManualPaymentHandlerDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseManualSubmission(c);
  if (parsed instanceof Response) return parsed;
  const product = resolveManualPaymentProduct(parsed.planTier, parsed.billingPeriod);
  if (product === null) return jsonError(400, "unknown_product", "Unknown billing product.");
  if (parsed.amountCents !== product.amountCents) {
    return jsonError(400, "amount_mismatch", "Payment amount does not match catalog price.");
  }
  if (parsed.currency !== product.currency) {
    return jsonError(400, "currency_mismatch", "Payment currency does not match catalog.");
  }
  const validation = validateLogoImageBytes(
    parsed.receiptBytes,
    parsed.receiptMimeType,
    MAX_MANUAL_RECEIPT_BYTES,
  );
  if (!validation.ok) {
    const status = validation.code === "image_too_large" ? 413 : 400;
    return jsonError(status, validation.code, validation.message);
  }
  const sessionId = randomUuid();
  const receiptR2Key = buildManualReceiptKey(ownerId, sessionId, validation.ext);
  await deps.storage.putObject({
    key: receiptR2Key,
    bytes: parsed.receiptBytes,
    contentType: validation.mimeType,
    cacheControl: "private, no-store",
  });
  try {
    const session = await deps.repo.create({
      id: sessionId,
      userId: ownerId,
      planTier: parsed.planTier,
      billingPeriod: parsed.billingPeriod,
      amountCents: product.amountCents,
      currency: product.currency,
      receiptR2Key,
      receiptMimeType: validation.mimeType,
      referenceNote: parsed.referenceNote,
    });
    return jsonResponse(201, { session });
  } catch (err) {
    await bestEffortDelete(deps.storage, receiptR2Key);
    throw err;
  }
}

function mapSessionRow(row: typeof manualPaymentSessions.$inferSelect): ManualPaymentSessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    planTier: row.planTier,
    billingPeriod: row.billingPeriod,
    amountCents: row.amountCents,
    currency: row.currency,
    receiptR2Key: row.receiptR2Key,
    receiptMimeType: row.receiptMimeType,
    referenceNote: row.referenceNote,
    status: row.status as ManualPaymentStatus,
    reviewedBy: row.reviewedBy,
    reviewNote: row.reviewNote,
    reviewedAt: row.reviewedAt !== null ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Drizzle-backed repository for `manual_payment_sessions`. */
export function createDrizzleManualPaymentRepository(db: MuejamDatabase): IManualPaymentRepository {
  return {
    async create(input) {
      const rows = await db
        .insert(manualPaymentSessions)
        .values({ ...input, status: "pending" })
        .returning();
      const first = rows[0];
      if (first === undefined) throw new Error("Failed to insert manual payment session.");
      return mapSessionRow(first);
    },
    async findById(sessionId) {
      const rows = await db
        .select()
        .from(manualPaymentSessions)
        .where(eq(manualPaymentSessions.id, sessionId))
        .limit(1);
      return rows[0] !== undefined ? mapSessionRow(rows[0]) : null;
    },
    async list({ status, limit }) {
      const query = db.select().from(manualPaymentSessions);
      const rows =
        status !== undefined
          ? await query
              .where(eq(manualPaymentSessions.status, status))
              .orderBy(desc(manualPaymentSessions.createdAt))
              .limit(limit)
          : await query.orderBy(desc(manualPaymentSessions.createdAt)).limit(limit);
      return rows.map(mapSessionRow);
    },
    async listByUser(userId, limit) {
      const rows = await db
        .select()
        .from(manualPaymentSessions)
        .where(eq(manualPaymentSessions.userId, userId))
        .orderBy(desc(manualPaymentSessions.createdAt))
        .limit(limit);
      return rows.map(mapSessionRow);
    },
    async markReviewed(input) {
      const reviewedAt = new Date(input.reviewedAtMs);
      const rows = await db
        .update(manualPaymentSessions)
        .set({
          status: input.status,
          reviewedBy: input.reviewedBy,
          reviewNote: input.reviewNote,
          reviewedAt,
          updatedAt: reviewedAt,
        })
        .where(
          and(
            eq(manualPaymentSessions.id, input.sessionId),
            eq(manualPaymentSessions.status, "pending"),
          ),
        )
        .returning();
      return rows[0] !== undefined ? mapSessionRow(rows[0]) : null;
    },
  };
}

/** Registers protected manual payment submission route (`POST /api/payments/manual`). */
export function registerManualPaymentRoutes(
  app: Hono<EdgeEnv>,
  deps: ManualPaymentHandlerDeps,
): void {
  app.post("/api/payments/manual", (c) => handleSubmitManualPayment(c, deps));
}
