import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

export const TINY_PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082",
  "hex",
);

export type StubViewerRole = "free" | "paid" | "reviewer_no_mfa" | "reviewer_mfa" | "anon";

export interface BillingStubSession {
  id: string;
  userId: string;
  planTier: string;
  billingPeriod: string;
  amountCents: number;
  currency: string;
  receiptMimeType: string;
  referenceNote: string;
  status: "pending" | "approved" | "rejected";
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface BillingEdgeStub {
  readonly origin: string;
  setMode(mode: StubViewerRole): void;
  setPaymentPollSequence(statuses: readonly string[]): void;
  setForceConflictNextReview(next: boolean): void;
  readonly lastManualBody: () => Record<string, unknown> | null;
  readonly sessions: readonly BillingStubSession[];
  close(): Promise<void>;
}

interface StubState {
  mode: StubViewerRole;
  pollSeq: string[];
  pollIdx: number;
  forceConflict: boolean;
  lastManual: Record<string, unknown> | null;
  sessions: BillingStubSession[];
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function buildViewer(mode: StubViewerRole): Record<string, unknown> | null {
  if (mode === "anon") return null;
  if (mode === "reviewer_no_mfa") {
    return {
      id: "11111111-1111-4111-8111-111111111111",
      email: "rev@muejam.com",
      displayName: "Reviewer",
      avatarUrl: null,
      mfaEnabled: false,
      roles: ["payment_reviewer"],
    };
  }
  if (mode === "reviewer_mfa") {
    return {
      id: "22222222-2222-4222-8222-222222222222",
      email: "rev-mfa@muejam.com",
      displayName: "Verified Reviewer",
      avatarUrl: null,
      mfaEnabled: true,
      mfaVerified: true,
      roles: ["payment_reviewer"],
    };
  }
  return {
    id: "33333333-3333-4333-8333-333333333333",
    email: "user@muejam.com",
    displayName: "Creator User",
    avatarUrl: null,
    mfaEnabled: false,
    roles: ["user"],
  };
}

function buildPaymentsPayload(s: StubState) {
  if (s.pollSeq.length === 0) return { payments: [], manualSessions: s.sessions };
  const idx = Math.min(s.pollIdx++, s.pollSeq.length - 1);
  const status = s.pollSeq[idx] ?? "pending";
  return {
    payments: [
      {
        id: "pay-1",
        provider: "paymob",
        providerTxId: "tx-1",
        status,
        amountCents: 49_900,
        currency: "EGP",
        deltaCredits: status === "paid" ? 250 : 0,
        createdAt: "2026-12-25T15:00:00.000Z",
      },
    ],
    manualSessions: s.sessions,
  };
}

const READ_HANDLERS: Record<string, (res: ServerResponse, s: StubState) => void> = {
  "/api/auth/me": (res, s) => {
    const viewer = buildViewer(s.mode);
    sendJson(
      res,
      viewer ? 200 : 401,
      viewer ? { user: viewer } : { error: { code: "unauthorized" } },
    );
  },
  "/api/auth/logout": (res) => sendJson(res, 200, { ok: true }),
  "/api/user/subscription": (res, s) => {
    const sub =
      s.mode === "paid"
        ? {
            id: "sub-1",
            planTier: "creator",
            billingPeriod: "monthly",
            status: "active",
            amountCents: 49_900,
            currency: "EGP",
            monthlyCreditGrant: 250,
            currentPeriodEnd: "2027-06-01T00:00:00.000Z",
          }
        : null;
    sendJson(res, 200, { subscription: sub });
  },
  "/api/user/shared-wallet": (res, s) => {
    const paid = s.mode === "paid";
    sendJson(res, 200, {
      available: paid ? 250 : 0,
      reserved: 0,
      currency: "EGP",
      planTier: paid ? "creator" : "free",
      updatedAt: "2026-12-25T00:00:00.000Z",
    });
  },
  "/api/user/limits": (res, s) => {
    const paid = s.mode === "paid";
    sendJson(res, 200, {
      planTier: paid ? "creator" : "free",
      freeRunsUsedThisMonth: 2,
      freeRunsLimit: 5,
      availableCredits: paid ? 250 : 0,
    });
  },
  "/api/user/payments": (res, s) => sendJson(res, 200, buildPaymentsPayload(s)),
};

async function handleManualPost(
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  const body = await readJson(req);
  s.lastManual = body;
  s.sessions.unshift({
    id: `sess-${s.sessions.length + 1}`,
    userId: "33333333-3333-4333-8333-333333333333",
    planTier: String(body.planTier ?? "creator"),
    billingPeriod: String(body.billingPeriod ?? "monthly"),
    amountCents: Number(body.amountCents ?? 0),
    currency: String(body.currency ?? "EGP"),
    receiptMimeType: String(body.receiptMimeType ?? "image/png"),
    referenceNote: String(body.referenceNote ?? ""),
    status: "pending",
    reviewNote: null,
    reviewedAt: null,
    createdAt: "2026-12-26T00:00:00.000Z",
  });
  sendJson(res, 201, { ok: true });
}

async function handleAdminReview(
  path: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  if (s.mode !== "reviewer_mfa") {
    sendJson(res, 403, { error: { code: "mfa_verification_required" } });
    return;
  }
  if (s.forceConflict) {
    s.forceConflict = false;
    sendJson(res, 409, { error: { code: "already_reviewed" } });
    return;
  }
  const body = await readJson(req);
  const row = s.sessions.find((item) => item.id === (path.split("/")[4] ?? ""));
  if (!row) {
    sendJson(res, 404, { error: { code: "not_found" } });
    return;
  }
  row.status = body.decision === "approve" ? "approved" : "rejected";
  row.reviewNote = typeof body.reviewNote === "string" ? body.reviewNote : null;
  row.reviewedAt = "2026-12-26T00:01:00.000Z";
  sendJson(res, 200, { session: row });
}

function handleAdminList(incoming: URL, res: ServerResponse, s: StubState): void {
  if (s.mode !== "reviewer_mfa") {
    sendJson(res, 403, { error: { code: "mfa_verification_required" } });
    return;
  }
  const status = incoming.searchParams.get("status");
  sendJson(res, 200, {
    sessions: status ? s.sessions.filter((item) => item.status === status) : s.sessions,
  });
}

async function dispatchRequest(
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  const incoming = new URL(req.url ?? "/", "http://127.0.0.1");
  const reader = READ_HANDLERS[incoming.pathname];
  if (reader) {
    reader(res, s);
    return;
  }
  const method = req.method ?? "GET";
  if (incoming.pathname === "/api/payments/manual" && method === "POST") {
    await handleManualPost(req, res, s);
    return;
  }
  if (incoming.pathname === "/api/admin/payments" && method === "GET") {
    handleAdminList(incoming, res, s);
    return;
  }
  if (incoming.pathname.endsWith("/review") && method === "POST") {
    await handleAdminReview(incoming.pathname, req, res, s);
    return;
  }
  sendJson(res, 404, { error: { code: "not_found" } });
}

export async function startBillingEdgeStub(): Promise<BillingEdgeStub> {
  const s: StubState = {
    mode: "free",
    pollSeq: [],
    pollIdx: 0,
    forceConflict: false,
    lastManual: null,
    sessions: [
      {
        id: "sess-1",
        userId: "33333333-3333-4333-8333-333333333333",
        planTier: "creator",
        billingPeriod: "monthly",
        amountCents: 49_900,
        currency: "EGP",
        receiptMimeType: "image/png",
        referenceNote: "تحويل بنكي رقم 77",
        status: "pending",
        reviewNote: null,
        reviewedAt: null,
        createdAt: "2026-12-25T10:00:00.000Z",
      },
      {
        id: "sess-2",
        userId: "33333333-3333-4333-8333-333333333333",
        planTier: "pro",
        billingPeriod: "annual",
        amountCents: 999_000,
        currency: "EGP",
        receiptMimeType: "image/webp",
        referenceNote: "REF-2026-PRO",
        status: "approved",
        reviewNote: "Verified",
        reviewedAt: "2026-12-25T12:00:00.000Z",
        createdAt: "2026-12-24T09:00:00.000Z",
      },
    ],
  };

  const server = createServer((req, res) => {
    void dispatchRequest(req, res, s);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  return {
    origin: `http://127.0.0.1:${addr.port}`,
    setMode: (next) => {
      s.mode = next;
    },
    setPaymentPollSequence: (statuses) => {
      s.pollSeq = [...statuses];
      s.pollIdx = 0;
    },
    setForceConflictNextReview: (next) => {
      s.forceConflict = next;
    },
    lastManualBody: () => s.lastManual,
    sessions: s.sessions,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
