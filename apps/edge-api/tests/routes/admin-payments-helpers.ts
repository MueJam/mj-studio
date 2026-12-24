import { afterEach, vi } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  type AdminAuditEntryRecord,
  type AdminRoleRecord,
  type IAdminAuditRepository,
  type IAdminRoleRepository,
  registerAdminPaymentRoutes,
} from "../../src/routes/admin-payments";
import {
  CENTRAL_PAY_PUBLIC_ROUTES,
  type ICentralPayAdapter,
  registerCentralPayRoutes,
} from "../../src/routes/billing/central-pay";
import {
  type CreateManualPaymentInput,
  type IManualPaymentRepository,
  type ManualPaymentSessionRecord,
  registerManualPaymentRoutes,
} from "../../src/routes/billing/manual-payments";
import { type IUsageReader, registerUsageRoutes } from "../../src/routes/usage";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";
import { InMemoryWasabiAdapter } from "./media/helpers";

export const CENTRAL_SECRET = "central_pay_test_hmac_secret_2026";
export const ADMIN_SESSION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const OTHER_SESSION_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let dbCtx: LedgerTestDb | null = null;
export async function closeCurrentDb(): Promise<void> {
  await dbCtx?.close();
  dbCtx = null;
}
afterEach(async () => {
  await closeCurrentDb();
});

function createInMemoryManualRepo(clock: () => number): IManualPaymentRepository & {
  readonly rows: Map<string, ManualPaymentSessionRecord>;
} {
  const rows = new Map<string, ManualPaymentSessionRecord>();
  return {
    rows,
    async create(input: CreateManualPaymentInput) {
      const nowIso = new Date(clock()).toISOString();
      const rec: ManualPaymentSessionRecord = {
        ...input,
        status: "pending",
        reviewedBy: null,
        reviewNote: null,
        reviewedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      rows.set(rec.id, rec);
      return rec;
    },
    async findById(id) {
      return rows.get(id) ?? null;
    },
    async list({ status, limit }) {
      const all = Array.from(rows.values());
      const filtered = status === undefined ? all : all.filter((r) => r.status === status);
      return filtered.slice(0, limit);
    },
    async listByUser(userId, limit) {
      return Array.from(rows.values())
        .filter((r) => r.userId === userId)
        .slice(0, limit);
    },
    async markReviewed(input) {
      const ex = rows.get(input.sessionId);
      if (ex === undefined || ex.status !== "pending") return null;
      const iso = new Date(input.reviewedAtMs).toISOString();
      const next: ManualPaymentSessionRecord = {
        ...ex,
        status: input.status,
        reviewedBy: input.reviewedBy,
        reviewNote: input.reviewNote,
        reviewedAt: iso,
        updatedAt: iso,
      };
      rows.set(next.id, next);
      return next;
    },
  };
}

export function authedJson(
  path: string,
  method: "GET" | "POST",
  cookie: string,
  body?: unknown,
  origin: string = TEST_APP_ORIGIN,
): Request {
  const headers: Record<string, string> = { cookie, origin };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export async function buildHarness(options: { readonly hasPaid?: boolean } = {}) {
  dbCtx = await createLedgerTestDb();
  const clock = createTestClock(Date.UTC(2026, 11, 24, 14, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const userA = await seedUserProject(dbCtx, "alice-pay@muejam.test");
  const userB = await seedUserProject(dbCtx, "bob-pay@muejam.test");
  const admin = await seedUserProject(dbCtx, "admin-pay@muejam.test");
  const revokedAdmin = await seedUserProject(dbCtx, "revoked-pay@muejam.test");

  const cookieA = await createAccessCookieHeader(secCfg, { sub: userA.userId, nowMs: clock.now() });
  const cookieB = await createAccessCookieHeader(secCfg, { sub: userB.userId, nowMs: clock.now() });
  const adminMfaCookie = await createAccessCookieHeader(secCfg, {
    sub: admin.userId,
    sid: ADMIN_SESSION_ID,
    nowMs: clock.now(),
  });
  const adminNoMfaCookie = await createAccessCookieHeader(secCfg, {
    sub: admin.userId,
    sid: OTHER_SESSION_ID,
    nowMs: clock.now(),
  });
  const revokedCookie = await createAccessCookieHeader(secCfg, {
    sub: revokedAdmin.userId,
    sid: ADMIN_SESSION_ID,
    nowMs: clock.now(),
  });

  const storage = new InMemoryWasabiAdapter();
  const manualRepo = createInMemoryManualRepo(clock.now);
  const roles = new Map<string, AdminRoleRecord>([
    [admin.userId, { userId: admin.userId, role: "payment_reviewer", revokedAt: null }],
    [
      revokedAdmin.userId,
      {
        userId: revokedAdmin.userId,
        role: "super_admin",
        revokedAt: new Date(clock.now() - 1_000).toISOString(),
      },
    ],
  ]);
  const adminRoles: IAdminRoleRepository = {
    findActiveRole: async (userId) => roles.get(userId) ?? null,
  };
  const auditRows: AdminAuditEntryRecord[] = [];
  const auditLog: IAdminAuditRepository = {
    async record(input) {
      const rec: AdminAuditEntryRecord = {
        id: `audit-${auditRows.length + 1}`,
        ...input,
        createdAt: new Date(clock.now()).toISOString(),
      };
      auditRows.push(rec);
      return rec;
    },
  };
  const verifiedMfaSessions = new Set<string>([`${admin.userId}:${ADMIN_SESSION_ID}`]);
  const centralAdapter: ICentralPayAdapter = {
    createSession: vi.fn(async (input) => ({
      sessionId: `cp_sess_${input.sku}`,
      checkoutUrl: `https://pay.central.example/checkout/${input.sku}`,
      expiresAtMs: clock.now() + 900_000,
    })),
  };
  const usageReader: IUsageReader = {
    getSummary: async () => ({
      availableCredits: 500,
      reservedCredits: 25,
      freeRunsUsedThisMonth: 1,
      freeRunsLimit: 5,
      planTier: "pro",
    }),
    getSubscription: async () => null,
    getLedgerHistory: async () => [],
    listPayments: async (userId, limit) => ({
      payments:
        userId === userA.userId
          ? [
              {
                id: "pay-a-1",
                provider: "central_pay",
                providerTxId: "cp-tx-1",
                status: "settled",
                amountCents: 99_900,
                currency: "EGP",
                deltaCredits: 750,
                createdAt: new Date(clock.now()).toISOString(),
              },
            ].slice(0, limit)
          : [],
      manualSessions: (await manualRepo.listByUser(userId, limit)).map((s) => ({
        id: s.id,
        planTier: s.planTier,
        billingPeriod: s.billingPeriod,
        amountCents: s.amountCents,
        currency: s.currency,
        status: s.status,
        referenceNote: s.referenceNote,
        reviewNote: s.reviewNote,
        reviewedAt: s.reviewedAt,
        createdAt: s.createdAt,
      })),
    }),
    getSharedWallet: async (userId) => ({
      available: userId === userA.userId ? 750 : 10,
      reserved: userId === userA.userId ? 50 : 0,
      currency: "EGP",
      planTier: userId === userA.userId ? "pro" : "free",
      updatedAt: new Date(clock.now()).toISOString(),
    }),
  };

  const app = createEdgeSecurityApp({
    config: secCfg,
    nowFn: clock.now,
    extraPublicRoutes: CENTRAL_PAY_PUBLIC_ROUTES,
  });
  registerUsageRoutes(app, usageReader);
  registerCentralPayRoutes(app, {
    config: { appOrigin: TEST_APP_ORIGIN, webhookSecret: CENTRAL_SECRET },
    adapter: centralAdapter,
    accountReader: { hasLivePaidSubscription: async () => options.hasPaid ?? false },
    ledgerExecutor: dbCtx.executor,
    nowFn: clock.now,
  });
  registerManualPaymentRoutes(app, { repo: manualRepo, storage, nowFn: clock.now });
  registerAdminPaymentRoutes(app, {
    adminRoles,
    auditLog,
    manualPayments: manualRepo,
    ledgerExecutor: dbCtx.executor,
    isMfaVerified: async (u, s) => verifiedMfaSessions.has(`${u}:${s}`),
    appOrigin: TEST_APP_ORIGIN,
    nowFn: clock.now,
  });

  return {
    dbCtx,
    app,
    clock,
    storage,
    manualRepo,
    auditRows,
    centralAdapter,
    userA,
    userB,
    admin,
    cookieA,
    cookieB,
    adminMfaCookie,
    adminNoMfaCookie,
    revokedCookie,
  };
}
