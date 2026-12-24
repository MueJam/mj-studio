import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { muejamSchema, users } from "../../../../packages/db/src/schema";
import { createMuejamEdgeApp } from "../../src/app";
import {
  type AuthEmailMessage,
  type AuthEmailSender,
  createBetterAuthBridge,
  createMuejamAuth,
} from "../../src/auth/better-auth";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createTestEnv } from "./helpers";

const ORIGIN = "https://studio.muejam.test";
const MIGRATION_PATHS = [
  "../../../../packages/db/drizzle/0000_init.sql",
  "../../../../packages/db/drizzle/0003_better_auth.sql",
] as const;

interface Harness {
  readonly auth: ReturnType<typeof createMuejamAuth>;
  readonly emails: AuthEmailMessage[];
  readonly findUsers: () => Promise<Array<{ email: string; displayName: string }>>;
  readonly close: () => Promise<void>;
}

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length > 0) await closers.pop()?.();
});

async function createHarness(): Promise<Harness> {
  const pg = new PGlite();
  for (const rel of MIGRATION_PATHS) {
    await pg.exec(readFileSync(join(import.meta.dirname, rel), "utf8"));
  }
  const db = drizzle(pg, { schema: muejamSchema });
  const emails: AuthEmailMessage[] = [];
  const emailSender: AuthEmailSender = {
    send: async (message) => {
      emails.push(message);
    },
  };
  const auth = createMuejamAuth({
    db: db as unknown as Parameters<typeof createMuejamAuth>[0]["db"],
    appOrigin: ORIGIN,
    secret: "test-secret-value-at-least-32-characters-long",
    emailSender,
    onUserCreated: async (user) => {
      await db
        .insert(users)
        .values({ id: user.id, email: user.email, displayName: user.name })
        .onConflictDoNothing();
    },
  });
  const close = async () => {
    await pg.close();
  };
  closers.push(close);
  return {
    auth,
    emails,
    findUsers: () =>
      db
        .select({ email: users.email, displayName: users.displayName })
        .from(users)
        .where(eq(users.email, "creator@example.com")),
    close,
  };
}

function post(path: string, body: unknown, cookie?: string): Request {
  const headers = new Headers({
    origin: ORIGIN,
    "content-type": "application/json",
  });
  if (cookie !== undefined) headers.set("cookie", cookie);
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

function cookieHeaderFrom(response: Response): string {
  const headers = response.headers as unknown as { getSetCookie?: () => string[] };
  const values = headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
  return values
    .filter(Boolean)
    .map((value) => value.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

function firstUrl(text: string): string {
  const match = /https:\/\/[^\s]+/.exec(text);
  if (match === null) throw new Error("Expected an auth URL in the email.");
  return match[0];
}

describe("Better Auth integration", () => {
  it("signs up, verifies email, signs in with a session cookie, and provisions the app user", async () => {
    const harness = await createHarness();

    const signUp = await harness.auth.handler(
      post("/api/auth/sign-up/email", {
        name: "Creator",
        email: "Creator@Example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signUp.status).toBe(200);
    expect(harness.emails).toHaveLength(1);
    expect(harness.emails[0]?.to).toBe("creator@example.com");

    const verifyUrl = new URL(firstUrl(harness.emails[0]?.text ?? ""));
    const verify = await harness.auth.handler(
      new Request(verifyUrl.toString(), { method: "GET", headers: { origin: ORIGIN } }),
    );
    expect([200, 302]).toContain(verify.status);

    const signIn = await harness.auth.handler(
      post("/api/auth/sign-in/email", {
        email: "creator@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signIn.status).toBe(200);
    const cookie = cookieHeaderFrom(signIn);
    expect(cookie).toContain("muejam.session_token=");

    const sessionResponse = await harness.auth.handler(
      new Request(`${ORIGIN}/api/auth/get-session`, {
        method: "GET",
        headers: { origin: ORIGIN, cookie },
      }),
    );
    expect(sessionResponse.status).toBe(200);
    const session = (await sessionResponse.json()) as {
      user?: { email?: string };
      session?: { id?: string };
    };
    expect(session.user?.email).toBe("creator@example.com");
    expect(session.session?.id).toMatch(/^[0-9a-f-]{36}$/i);

    expect(await harness.findUsers()).toEqual([
      { email: "creator@example.com", displayName: "Creator" },
    ]);

    const signOut = await harness.auth.handler(post("/api/auth/sign-out", {}, cookie));
    expect(signOut.status).toBe(200);
    const afterSignOut = await harness.auth.handler(
      new Request(`${ORIGIN}/api/auth/get-session`, {
        method: "GET",
        headers: { origin: ORIGIN, cookie },
      }),
    );
    expect(await afterSignOut.text()).not.toContain("creator@example.com");
  });

  it("mounts Better Auth routes and accepts its session cookie on protected API routes", async () => {
    const harness = await createHarness();
    const bridge = createBetterAuthBridge(harness.auth);
    const app = createMuejamEdgeApp({
      securityConfig: loadEdgeSecurityConfig(createTestEnv()),
      betterAuth: bridge,
      projectsRepo: {
        listByOwner: async () => [],
        findByIdForOwner: async () => null,
        create: async () => {
          throw new Error("unused");
        },
        update: async () => null,
        remove: async () => false,
        listTxSince: async () => null,
        appendTxAtomic: async () => ({ ok: false, reason: "not_found" }),
      },
    });

    const denied = await app.request(`${ORIGIN}/api/projects`, { method: "GET" });
    expect(denied.status).toBe(401);

    const signUp = await harness.auth.handler(
      post("/api/auth/sign-up/email", {
        name: "Creator",
        email: "api@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signUp.status).toBe(200);
    const verifyUrl = firstUrl(harness.emails[0]?.text ?? "");
    await harness.auth.handler(new Request(verifyUrl, { method: "GET" }));
    const signIn = await harness.auth.handler(
      post("/api/auth/sign-in/email", {
        email: "api@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signIn.status).toBe(200);
    const cookie = cookieHeaderFrom(signIn);

    const allowed = await app.request(`${ORIGIN}/api/projects`, {
      method: "GET",
      headers: { cookie },
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ projects: [] });

    const signUpThroughApp = await app.request(
      `${ORIGIN}/api/auth/sign-up/email`,
      post("/api/auth/sign-up/email", {
        name: "Second",
        email: "second@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signUpThroughApp.status).toBe(200);
  });

  it("sends a password reset link and rejects unverified sign-in", async () => {
    const harness = await createHarness();
    const signUp = await harness.auth.handler(
      post("/api/auth/sign-up/email", {
        name: "Creator",
        email: "reset@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(signUp.status).toBe(200);

    const blocked = await harness.auth.handler(
      post("/api/auth/sign-in/email", {
        email: "reset@example.com",
        password: "correct-horse-battery",
      }),
    );
    expect(blocked.status).toBe(403);

    const forgot = await harness.auth.handler(
      post("/api/auth/request-password-reset", { email: "reset@example.com" }),
    );
    expect(forgot.status).toBe(200);
    const resetMessage = harness.emails.find((mail) => mail.subject.includes("Reset"));
    expect(resetMessage).toBeDefined();
    const resetUrl = new URL(firstUrl(resetMessage?.text ?? ""));
    const token = resetUrl.searchParams.get("token");
    expect(token).toBeTruthy();

    const reset = await harness.auth.handler(
      post("/api/auth/reset-password", {
        token,
        newPassword: "a-new-long-password",
      }),
    );
    expect(reset.status).toBe(200);
  });
});
