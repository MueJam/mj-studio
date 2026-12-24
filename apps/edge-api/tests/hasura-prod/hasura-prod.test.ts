import { describe, expect, it, vi } from "vitest";
import { createHasuraProdRuntime, signHasuraJwt, verifyHasuraJwt } from "../../src/hasura-prod";

const TEST_SECRET = "test-hasura-hs256-secret-key-at-least-32-chars";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const BASE_ENV = {
  HASURA_GRAPHQL_URL: "https://graphql.muejam.com/v1/graphql",
  HASURA_ADMIN_SECRET: "admin-secret-never-exposed",
  HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: "HS256", key: TEST_SECRET }),
  APP_ORIGIN: "http://127.0.0.1:5173",
  SUPER_ADMIN_USER_ID: "11111111-1111-4111-8111-111111111111",
};

const MOCK_RESPONSES: readonly [string, unknown][] = [
  [
    "GetUserByEmail",
    {
      auth_users: [
        {
          id: USER_ID,
          display_name: "Youssef",
          email: "creator@muejam.com",
          avatar_url: null,
          email_verified: true,
          disabled: false,
          password_hash: "$2b$10$mockhash",
          default_role: "user",
          user_roles: [{ role: "user" }],
        },
      ],
    },
  ],
  [
    "GetUserById",
    {
      auth_users_by_pk: {
        id: USER_ID,
        display_name: "Youssef",
        email: "creator@muejam.com",
        avatar_url: null,
        email_verified: true,
        disabled: false,
        default_role: "user",
        user_roles: [{ role: "user" }],
      },
    },
  ],
  [
    "GetProjects",
    {
      Voice_Studio_projects: [
        {
          id: "proj-1",
          name: "Prod Project",
          description: "Existing prod data",
          crated_at: "2026-12-01T10:00:00Z",
          blocks_json: { version: 2 },
          book_URL: null,
        },
      ],
    },
  ],
  [
    "GetSharedMuejamWallet",
    {
      libaray_user_wallets_by_pk: { balance_egp: 250, updated_at: "2026-12-01T00:00:00Z" },
      libaray_wallet_transactions: [],
      libaray_referral_codes_by_pk: { code: "MJ-ABC123" },
      libaray_referrals: [],
      Voice_Studio_credit_wallets: [
        {
          id: "w-1",
          period: "2026-12-01",
          plan: "pro",
          monthly_credits: 6000,
          used_credits: 1200,
          reserved_credits: 300,
        },
      ],
      Voice_Studio_payments: [{ id: "pay-1", status: "paid", amount: 499 }],
    },
  ],
  [
    "DeleteProjectAndRelations",
    {
      delete_Voice_Studio_blocks: { affected_rows: 2 },
      delete_Voice_Studio_Asset: { affected_rows: 1 },
      delete_Voice_Studio_projects_by_pk: { id: "proj-1" },
    },
  ],
];

function resolveMockResponse(query: string, projectId: string | undefined): Response {
  if (query.includes("GetStudioProject")) {
    return Response.json({
      data: {
        Voice_Studio_projects:
          projectId === "proj-1"
            ? [{ id: "proj-1", name: "Prod", description: "", crated_at: "2026-12-01T10:00:00Z" }]
            : [],
      },
    });
  }
  if (query.includes("InsertProjects")) {
    return Response.json({ errors: [{ message: "PROJECT_LIMIT_REACHED" }] });
  }
  const hit = MOCK_RESPONSES.find(([key]) => query.includes(key));
  return Response.json({ data: hit !== undefined ? hit[1] : {} });
}

describe("hasura-prod shared backend bridge", () => {
  it("signs and verifies exact Hasura HS256 JWTs and enforces Super Admin MFA claim", async () => {
    const nowSec = 1_700_000_000;
    const token = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: USER_ID,
      allowedRoles: ["user"],
      defaultRole: "user",
      expiresInSec: 3600,
      nowSec,
    });
    const ok = await verifyHasuraJwt(token, TEST_SECRET, {
      nowSec,
      superAdminUserId: BASE_ENV.SUPER_ADMIN_USER_ID,
    });
    expect(ok?.userId).toBe(USER_ID);
    expect(await verifyHasuraJwt(`${token}x`, TEST_SECRET, { nowSec })).toBeNull();

    const adminNoMfa = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: BASE_ENV.SUPER_ADMIN_USER_ID,
      allowedRoles: ["user", "super_admin"],
      defaultRole: "user",
      expiresInSec: 3600,
      nowSec,
    });
    expect(
      await verifyHasuraJwt(adminNoMfa, TEST_SECRET, {
        nowSec,
        superAdminUserId: BASE_ENV.SUPER_ADMIN_USER_ID,
      }),
    ).toBeNull();
  });

  it("handles bcrypt login, GetProjects, GetSharedMuejamWallet, and server-side admin DeleteProjectAndRelations", async () => {
    const seenHeaders: { query: string; hasAdmin: boolean }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query?: string;
        variables?: { id?: string };
      };
      const q = body.query ?? "";
      seenHeaders.push({
        query: q,
        hasAdmin: new Headers(init?.headers).has("x-hasura-admin-secret"),
      });
      return resolveMockResponse(q, body.variables?.id);
    });

    const { app } = createHasuraProdRuntime(
      BASE_ENV,
      {
        hash: async (pw) => `$2b$10$${pw}`,
        verify: async (pw, hash) => pw === "CorrectPass123" && hash === "$2b$10$mockhash",
      },
      fetchMock,
    );

    expect((await app.request("/api/projects")).status).toBe(401);
    const loginRes = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "creator@muejam.com", password: "CorrectPass123" }),
    });
    expect(loginRes.status).toBe(200);
    const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    const projRes = await app.request("/api/projects", { headers: { cookie: cookiePair } });
    expect(projRes.status).toBe(200);
    const proj = (await projRes.json()) as { projects: { title: string; createdAt: string }[] };
    expect(proj.projects[0]?.title).toBe("Prod Project");

    // Cross-tenant delete rejected before admin secret is ever used
    const denied = await app.request("/api/projects?projectId=other-proj", {
      method: "DELETE",
      headers: { cookie: cookiePair },
    });
    expect(denied.status).toBe(404);

    // Owned delete verifies ownership via user JWT, then executes DeleteProjectAndRelations via admin secret
    const del = await app.request("/api/projects?projectId=proj-1", {
      method: "DELETE",
      headers: { cookie: cookiePair },
    });
    expect(del.status).toBe(200);
    expect(
      seenHeaders.some((s) => s.query.includes("DeleteProjectAndRelations") && s.hasAdmin),
    ).toBe(true);

    // PROJECT_LIMIT_REACHED maps cleanly to 403
    const limited = await app.request("/api/projects", {
      method: "POST",
      headers: { cookie: cookiePair, "content-type": "application/json" },
      body: JSON.stringify({ title: "Fourth Project" }),
    });
    expect(limited.status).toBe(403);

    // Exact §8.7 shared wallet query returns authoritative remaining credits & library wallet
    const walletRes = await app.request("/api/user/shared-wallet", {
      headers: { cookie: cookiePair },
    });
    expect(walletRes.status).toBe(200);
    const wallet = (await walletRes.json()) as {
      credits: { remainingCredits: number };
      libraryWallet: { balance_egp: number };
      referralCode: string;
    };
    expect(wallet.credits.remainingCredits).toBe(4500);
    expect(wallet.libraryWallet.balance_egp).toBe(250);
    expect(wallet.referralCode).toBe("MJ-ABC123");
  });

  it("clears token cookie and returns 401 when Hasura responds with JWTExpired", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ errors: [{ message: "Could not verify JWT: JWTExpired" }] }),
    );
    const { app } = createHasuraProdRuntime(
      BASE_ENV,
      { hash: async () => "", verify: async () => false },
      fetchMock,
    );
    const res = await app.request("/api/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "query { __typename }" }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
