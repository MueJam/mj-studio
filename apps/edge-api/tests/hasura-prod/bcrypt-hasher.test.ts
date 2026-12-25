import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { createBcryptPasswordHasher, DEFAULT_BCRYPT_COST } from "../../src/hasura-prod";
import { createEdgeRuntime } from "../../src/runtime";

const TEST_SECRET = "test-hasura-hs256-secret-key-at-least-32-chars";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const PROD_ENV = {
  MUEJAM_BACKEND_MODE: "hasura-prod",
  HASURA_GRAPHQL_URL: "https://graphql.muejam.com/v1/graphql",
  HASURA_ADMIN_SECRET: "admin-secret-never-exposed",
  HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: "HS256", key: TEST_SECRET }),
  APP_ORIGIN: "https://studio.muejam.com",
};

function makeAuthMockResponse(
  query: string,
  realHash: string,
  onRegisterHash: (h: string) => void,
  passwordHash?: string,
): Response {
  if (query.includes("GetUserByEmail")) {
    return Response.json({
      data: {
        auth_users: [
          {
            id: USER_ID,
            display_name: "Youssef",
            email: "creator@muejam.com",
            avatar_url: null,
            email_verified: true,
            disabled: false,
            password_hash: realHash,
            default_role: "user",
            user_roles: [{ role: "user" }],
          },
        ],
      },
    });
  }
  if (query.includes("RegisterUser")) {
    onRegisterHash(passwordHash ?? "");
    return Response.json({
      data: {
        insert_auth_users_one: {
          id: USER_ID,
          email: "new@muejam.com",
          display_name: "New Creator",
          default_role: "user",
        },
      },
    });
  }
  if (query.includes("GetUserById")) {
    return Response.json({
      data: {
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
    });
  }
  return Response.json({ data: {} });
}

describe("bcryptjs pure-JS password hasher in hasura-prod mode", () => {
  it("verifies real $2b$10$ and $2a$10$ hashes and rejects wrong passwords", async () => {
    const hasher = createBcryptPasswordHasher(DEFAULT_BCRYPT_COST);
    const hash2b = await hasher.hash("CairoStudio!2026");
    expect(hash2b.startsWith("$2b$10$")).toBe(true);
    expect(await hasher.verify("CairoStudio!2026", hash2b)).toBe(true);
    expect(await hasher.verify("wrong-password", hash2b)).toBe(false);

    // Simulate legacy $2a$10$ production prefix stored by older bcryptjs/pgcrypto writers
    const hash2a = hash2b.replace(/^\$2b\$/, "$2a$");
    expect(await hasher.verify("CairoStudio!2026", hash2a)).toBe(true);
    expect(await hasher.verify("wrong-password", hash2a)).toBe(false);
    expect(await hasher.verify("", hash2b)).toBe(false);
  });

  it("authenticates sign-in and hashes register payloads by default in createEdgeRuntime", async () => {
    const realHash = await bcrypt.hash("CorrectHorse!99", 10);
    let capturedHash = "";
    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables?: { object?: { password_hash?: string } };
      };
      return makeAuthMockResponse(
        body.query,
        realHash,
        (h) => {
          capturedHash = h;
        },
        body.variables?.object?.password_hash,
      );
    };

    const rt = createEdgeRuntime(PROD_ENV, { hasuraFetchImpl: fetchImpl });

    const bad = await rt.app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "creator@muejam.com", password: "nope" }),
    });
    expect(bad.status).toBe(401);

    const ok = await rt.app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "creator@muejam.com", password: "CorrectHorse!99" }),
    });
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("token=");
    const cookiePair = setCookie.split(";")[0] ?? "";
    const me = await rt.app.request("/api/auth/me", {
      method: "GET",
      headers: { cookie: cookiePair },
    });
    expect(me.status).toBe(200);
    const meJson = (await me.json()) as { user: { id: string; mfaEnabled: boolean } };
    expect(meJson.user.id).toBe(USER_ID);
    expect(meJson.user.mfaEnabled).toBe(false);

    const reg = await rt.app.request("/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "new@muejam.com",
        password: "StrongPassword123",
        name: "New Creator",
      }),
    });
    expect(reg.status).toBe(201);
    expect(capturedHash.startsWith("$2b$10$")).toBe(true);
    expect(await bcrypt.compare("StrongPassword123", capturedHash)).toBe(true);
  });
});
