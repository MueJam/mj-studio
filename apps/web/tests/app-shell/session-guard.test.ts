import { describe, expect, it, vi } from "vitest";
import {
  buildSignInRedirectPath,
  requireAdminMfaViewer,
  requireWorkspaceViewer,
  resolveSafeWorkspaceNext,
  type WorkspaceViewer,
} from "../../src/modules/account/shell/session-guard";

const VALID_USER = {
  id: "user-1",
  email: "creator@muejam.com",
  displayName: "Youssef",
  avatarUrl: null,
  mfaEnabled: false,
  roles: ["user"],
};

describe("T-064 session-guard & fail-closed admin/MFA checks", () => {
  it("validates safe relative workspace next paths and rejects open redirects", () => {
    expect(resolveSafeWorkspaceNext("/en/projects?tab=all", "en")).toBe("/en/projects?tab=all");
    expect(resolveSafeWorkspaceNext("/ar/projects/123", "ar")).toBe("/ar/projects/123");
    expect(resolveSafeWorkspaceNext("//evil.example/x", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/\\evil", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("https://evil.example/en/projects", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/%2f%2fevil", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/ar/projects", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/en/../ar/projects", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/en/..//evil.com", "en")).toBe("/en/projects");
    expect(resolveSafeWorkspaceNext("/en/%2e%2e/ar/projects", "en")).toBe("/en/projects");
    expect(buildSignInRedirectPath("ar", "/ar/projects")).toBe("/ar/sign-in?next=%2Far%2Fprojects");
  });

  it("distinguishes 401 unauthenticated from 5xx/timeout/network/invalid_payload unavailable", async () => {
    const env = { EDGE_API_ORIGIN: "http://127.0.0.1:9999" };

    const noCookie = await requireWorkspaceViewer(new Headers(), { env });
    expect(noCookie).toEqual({ status: "unauthenticated" });

    const headers = new Headers({ cookie: "token=abc" });
    const fetch401 = vi.fn(async () => new Response("{}", { status: 401 }));
    expect(await requireWorkspaceViewer(headers, { env, fetchImpl: fetch401 })).toEqual({
      status: "unauthenticated",
    });

    const fetch503 = vi.fn(async () => new Response("{}", { status: 503 }));
    expect(await requireWorkspaceViewer(headers, { env, fetchImpl: fetch503 })).toEqual({
      status: "unavailable",
      reason: "http_error",
    });

    const fetchNet = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(await requireWorkspaceViewer(headers, { env, fetchImpl: fetchNet })).toEqual({
      status: "unavailable",
      reason: "network",
    });

    const fetchBadJson = vi.fn(async () => Response.json({ wrong: true }));
    expect(await requireWorkspaceViewer(headers, { env, fetchImpl: fetchBadJson })).toEqual({
      status: "unavailable",
      reason: "invalid_payload",
    });

    const invalidEdgeEnv = {
      EDGE_API_ORIGIN: "not-a-url",
      APP_ORIGIN: "https://app.example.com",
    };
    const fetchShouldNotRun = vi.fn(async () => Response.json({ user: VALID_USER }));
    expect(
      await requireWorkspaceViewer(headers, { env: invalidEdgeEnv, fetchImpl: fetchShouldNotRun }),
    ).toEqual({
      status: "unavailable",
      reason: "unconfigured",
    });
    expect(fetchShouldNotRun).not.toHaveBeenCalled();

    const fetchOk = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.cache).toBe("no-store");
      return Response.json({ user: VALID_USER });
    });
    const ok = await requireWorkspaceViewer(headers, { env, fetchImpl: fetchOk });
    expect(ok.status).toBe("authenticated");
    if (ok.status === "authenticated") {
      expect(ok.viewer.displayName).toBe("Youssef");
      expect(ok.viewer.roles).toEqual(["user"]);
    }
  });

  it("enforces BOTH admin role and MFA verification in requireAdminMfaViewer", () => {
    const base: WorkspaceViewer = {
      id: "u1",
      email: "a@muejam.com",
      displayName: "Admin",
      avatarUrl: null,
      mfaEnabled: true,
    };
    expect(requireAdminMfaViewer(null)).toBe(false);
    expect(requireAdminMfaViewer({ ...base, roles: ["user"] })).toBe(false);
    expect(requireAdminMfaViewer({ ...base, roles: ["admin"], mfaEnabled: false })).toBe(false);
    expect(
      requireAdminMfaViewer({ ...base, roles: ["admin"], mfaEnabled: true, mfaVerified: false }),
    ).toBe(false);
    expect(requireAdminMfaViewer(base)).toBe(false);
    expect(requireAdminMfaViewer({ ...base, roles: ["admin"], mfaEnabled: true })).toBe(true);
    expect(
      requireAdminMfaViewer({
        ...base,
        defaultRole: "super_admin",
        mfaEnabled: true,
        mfaVerified: true,
      }),
    ).toBe(true);
    expect(requireAdminMfaViewer({ ...base, roles: ["payment_reviewer"], mfaEnabled: true })).toBe(
      true,
    );
    expect(requireAdminMfaViewer({ ...base, roles: ["payment_reviewer"], mfaEnabled: false })).toBe(
      false,
    );
    expect(
      requireAdminMfaViewer({
        ...base,
        roles: ["payment_reviewer"],
        mfaEnabled: true,
        mfaVerified: false,
      }),
    ).toBe(false);
  });
});
