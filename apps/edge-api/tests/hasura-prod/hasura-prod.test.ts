import { describe, expect, it, vi } from "vitest";
import { createHasuraProdRuntime, signHasuraJwt, verifyHasuraJwt } from "../../src/hasura-prod";

const TEST_SECRET = "test-hasura-hs256-secret-key-at-least-32-chars";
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
          id: "22222222-2222-4222-8222-222222222222",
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
        id: "22222222-2222-4222-8222-222222222222",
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
    "ListMyStudioProjects",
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
    "GetSharedWallet",
    {
      Voice_Studio_credit_wallets: [
        {
          id: "w-1",
          plan: "pro",
          monthly_credits: 6000,
          used_credits: 1200,
          reserved_credits: 300,
          period: "2026-12-01",
        },
      ],
      Voice_Studio_subscriptions: [{ id: "sub-1", active: true }],
      libaray_user_wallets: [{ balance_egp: 250, updated_at: "2026-12-01T00:00:00Z" }],
      libaray_referral_codes: [{ code: "MJ-ABC123" }],
    },
  ],
];

describe("hasura-prod shared backend bridge", () => {
  it("signs and verifies exact Hasura HS256 JWTs and enforces Super Admin MFA claim", async () => {
    const nowSec = 1_700_000_000;
    const token = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: "22222222-2222-4222-8222-222222222222",
      allowedRoles: ["user"],
      defaultRole: "user",
      expiresInSec: 3600,
      nowSec,
    });
    const ok = await verifyHasuraJwt(token, TEST_SECRET, {
      nowSec,
      superAdminUserId: BASE_ENV.SUPER_ADMIN_USER_ID,
    });
    expect(ok?.userId).toBe("22222222-2222-4222-8222-222222222222");
    expect(ok?.allowedRoles).toEqual(["user"]);
    expect(await verifyHasuraJwt(`${token}x`, TEST_SECRET, { nowSec })).toBeNull();

    // Super admin without MFA claim must be rejected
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

    const adminWithMfa = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: BASE_ENV.SUPER_ADMIN_USER_ID,
      allowedRoles: ["user", "super_admin"],
      defaultRole: "user",
      expiresInSec: 3600,
      nowSec,
      mfa: { mfa: true, mfa_method: "totp", mfa_at: nowSec },
    });
    expect(
      (
        await verifyHasuraJwt(adminWithMfa, TEST_SECRET, {
          nowSec,
          superAdminUserId: BASE_ENV.SUPER_ADMIN_USER_ID,
        })
      )?.mfaVerified,
    ).toBe(true);
  });

  it("authenticates auth_users with bcrypt, sets HttpOnly token cookie, and reads Voice_Studio + libaray", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string };
      const q = body.query ?? "";
      const hit = MOCK_RESPONSES.find(([key]) => q.includes(key));
      return Response.json({ data: hit !== undefined ? hit[1] : {} });
    });

    const { app } = createHasuraProdRuntime(
      BASE_ENV,
      {
        hash: async (pw) => `$2b$10$${pw}`,
        verify: async (pw, hash) => pw === "CorrectPass123" && hash === "$2b$10$mockhash",
      },
      fetchMock,
    );

    // Unauthenticated projects must 401
    expect((await app.request("/api/projects")).status).toBe(401);

    // Login sets HttpOnly cookie `token`
    const loginRes = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "creator@muejam.com", password: "CorrectPass123" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("token=");
    expect(setCookie).toContain("HttpOnly");
    const cookiePair = setCookie.split(";")[0] ?? "";

    // Session endpoint returns Better Auth compatible shape
    const sessRes = await app.request("/api/auth/get-session", {
      headers: { cookie: cookiePair },
    });
    expect(sessRes.status).toBe(200);
    const sess = (await sessRes.json()) as { user: { email: string } };
    expect(sess.user.email).toBe("creator@muejam.com");

    // Projects reads exact crated_at legacy column
    const projRes = await app.request("/api/projects", { headers: { cookie: cookiePair } });
    expect(projRes.status).toBe(200);
    const proj = (await projRes.json()) as { projects: { title: string; createdAt: string }[] };
    expect(proj.projects[0]?.title).toBe("Prod Project");
    expect(proj.projects[0]?.createdAt).toBe("2026-12-01T10:00:00Z");

    // Shared wallet computes authoritative remaining_credits and returns libaray wallet read-only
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

  it("fails closed with 503 WALLET_UNAVAILABLE when Hasura wallet query throws", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });
    const { app } = createHasuraProdRuntime(
      BASE_ENV,
      { hash: async () => "", verify: async () => false },
      fetchMock,
    );
    const jwt = await signHasuraJwt({
      secretKey: TEST_SECRET,
      userId: "22222222-2222-4222-8222-222222222222",
      allowedRoles: ["user"],
      defaultRole: "user",
      expiresInSec: 3600,
    });
    const res = await app.request("/api/user/shared-wallet", {
      headers: { authorization: `Bearer ${jwt}` },
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: "WALLET_UNAVAILABLE" } });
  });
});
