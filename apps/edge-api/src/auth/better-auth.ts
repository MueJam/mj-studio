import {
  authAccounts,
  authSessions,
  authUsers,
  betterAuthSchema,
  type MuejamDatabase,
  users,
} from "@muejam/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, eq, sql } from "drizzle-orm";
import { parseAppOrigin } from "./config";

export interface AuthEmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface AuthEmailSender {
  send(message: AuthEmailMessage): Promise<void>;
}

export interface NewAuthUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

export interface BetterAuthOptions {
  readonly db: Parameters<typeof drizzleAdapter>[0];
  readonly appOrigin: string;
  readonly secret: string;
  readonly emailSender: AuthEmailSender;
  readonly onUserCreated?: (user: NewAuthUser) => Promise<void>;
  readonly onUserDeleted?: (user: NewAuthUser) => Promise<void>;
}

const MIN_SECRET_LENGTH = 32;

/**
 * Better Auth configuration for Muejam Studio.
 * Email/password with mandatory verification, password reset emails, UUID
 * identifiers and httpOnly secure session cookies scoped to APP_ORIGIN.
 */
export function createMuejamAuth(options: BetterAuthOptions) {
  if (options.secret.trim().length < MIN_SECRET_LENGTH) {
    throw new Error(`BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
  }
  const { appOrigin, emailSender } = options;
  return betterAuth({
    appName: "Muejam Studio",
    baseURL: appOrigin,
    secret: options.secret,
    trustedOrigins: [appOrigin],
    database: drizzleAdapter(options.db, {
      provider: "pg",
      schema: betterAuthSchema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, token }) => {
        const resetUrl = `${appOrigin}/auth/reset-password?token=${encodeURIComponent(token)}`;
        await emailSender.send({
          to: user.email,
          subject: "Reset your Muejam Studio password",
          text: `Reset your password using this link (valid for one hour): ${resetUrl}`,
          html: `<p>Reset your Muejam Studio password using the link below (valid for one hour):</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p>`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 3_600,
      sendVerificationEmail: async ({ user, token }) => {
        const verifyUrl = `${appOrigin}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/auth/verify-email")}`;
        await emailSender.send({
          to: user.email,
          subject: "Verify your Muejam Studio email",
          text: `Verify your email address to activate your Muejam Studio account: ${verifyUrl}`,
          html: `<p>Verify your email address to activate your Muejam Studio account:</p><p><a href="${escapeHtml(verifyUrl)}">Verify email</a></p>`,
        });
      },
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: true },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      cookiePrefix: "muejam",
      database: { generateId: "uuid" },
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: appOrigin.startsWith("https://"),
        path: "/",
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await options.onUserCreated?.({
              id: user.id,
              email: user.email,
              name: user.name,
            });
          },
        },
        delete: {
          after: async (user) => {
            await options.onUserDeleted?.({
              id: user.id,
              email: user.email,
              name: user.name,
            });
          },
        },
      },
    },
  });
}

export type MuejamAuth = ReturnType<typeof createMuejamAuth>;

export interface BetterAuthSession {
  readonly sub: string;
  readonly sid: string;
}

export interface BetterAuthBridge {
  handler(request: Request): Promise<Response>;
  resolveSession(headers: Headers): Promise<BetterAuthSession | null>;
  resetPasswordByEmail?(emailLower: string, newPassword: string): Promise<boolean>;
}

/** Adapts a Better Auth instance to the edge middleware and route layer. */
export function createBetterAuthBridge(auth: MuejamAuth, db?: MuejamDatabase): BetterAuthBridge {
  return {
    handler: (request) => auth.handler(request),
    resolveSession: async (headers) => {
      const session = await auth.api.getSession({ headers });
      if (session === null) return null;
      return { sub: session.user.id, sid: session.session.id };
    },
    ...(db !== undefined
      ? {
          resetPasswordByEmail: async (emailLower: string, newPassword: string) => {
            const rows = await db
              .select({ id: authUsers.id })
              .from(authUsers)
              .where(sql`lower(${authUsers.email}) = ${emailLower}`)
              .limit(1);
            const user = rows[0];
            if (user === undefined) return false;
            const ctx = await auth.$context;
            const hash = await ctx.password.hash(newPassword);
            const updated = await db
              .update(authAccounts)
              .set({ password: hash, updatedAt: new Date() })
              .where(
                and(eq(authAccounts.userId, user.id), eq(authAccounts.providerId, "credential")),
              )
              .returning({ id: authAccounts.id });
            if (updated.length === 0) return false;
            await db.delete(authSessions).where(eq(authSessions.userId, user.id));
            return true;
          },
        }
      : {}),
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface BetterAuthRuntimeOptions {
  readonly db: MuejamDatabase;
  readonly env: Record<string, string | undefined>;
  readonly emailSender?: AuthEmailSender;
}

/**
 * Production composition helper: builds Better Auth from `APP_ORIGIN` and
 * `BETTER_AUTH_SECRET`, provisions application `users` rows with matching UUIDs
 * and returns the bridge consumed by `createMuejamEdgeApp`.
 */
export function createBetterAuthRuntime(options: BetterAuthRuntimeOptions): BetterAuthBridge {
  const { db, env } = options;
  const appOrigin = parseAppOrigin(env.APP_ORIGIN ?? "");
  const secret = env.BETTER_AUTH_SECRET?.trim() ?? "";
  const emailSender = options.emailSender ?? createEnvEmailSender(env);
  const auth = createMuejamAuth({
    db,
    appOrigin,
    secret,
    emailSender,
    onUserCreated: async (user) => {
      await db
        .insert(users)
        .values({ id: user.id, email: user.email, displayName: user.name })
        .onConflictDoNothing();
    },
    onUserDeleted: async (user) => {
      await db.delete(users).where(eq(users.id, user.id));
    },
  });
  return createBetterAuthBridge(auth, db);
}

export function createEnvEmailSender(env: Record<string, string | undefined>): AuthEmailSender {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const from = env.AUTH_EMAIL_FROM?.trim() ?? "";
  if (apiKey.length === 0 || from.length === 0) {
    throw new Error("RESEND_API_KEY and AUTH_EMAIL_FROM are required to send auth email.");
  }
  return {
    async send(message) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      if (!response.ok) {
        throw new Error(`Auth email delivery failed with status ${response.status}.`);
      }
    },
  };
}
