import { afterEach, describe, expect, it, vi } from "vitest";
import {
  oauthStartUrl,
  requestPasswordReset,
  signInWithCredentials,
  signUpWithCredentials,
} from "../../src/features/site/lib/auth-client";
import { submitWaitlist } from "../../src/features/site/lib/waitlist";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => map,
  };
}

const validWaitlist = {
  email: "creator@example.com",
  role: "solo",
  intent: "updates",
  note: "",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("site auth client", () => {
  it("posts credentials with cookies to the T-026 auth endpoints", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      signInWithCredentials({ email: "a@b.co", password: "secret-pass" }),
    ).resolves.toEqual({ ok: true });
    await expect(
      signUpWithCredentials({ email: "a@b.co", password: "secret-pass" }),
    ).resolves.toEqual({ ok: true });
    await expect(requestPasswordReset("a@b.co")).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/sign-in",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.co", password: "secret-pass" }),
      }),
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/auth/sign-up");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/auth/forgot-password");
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      body: JSON.stringify({ email: "a@b.co" }),
    });
  });

  it("surfaces server error messages and handles unreachable services", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "invalid_credentials", message: "Email or password is incorrect." } },
          { status: 401 },
        ),
      ),
    );
    await expect(signInWithCredentials({ email: "a@b.co", password: "wrong" })).resolves.toEqual({
      ok: false,
      message: "Email or password is incorrect.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await expect(signInWithCredentials({ email: "a@b.co", password: "wrong" })).resolves.toEqual({
      ok: false,
      message: "Could not reach the account service. Try again.",
    });
  });

  it("builds safe OAuth start URLs with encoded providers and return paths", () => {
    expect(oauthStartUrl("github", "/studio/projects")).toBe(
      "/api/auth/oauth/github/start?returnPath=%2Fstudio%2Fprojects",
    );
    expect(oauthStartUrl("google")).toBe("/api/auth/oauth/google/start?returnPath=%2Fstudio");
  });
});

describe("early-access waitlist client", () => {
  it("validates fields before touching storage or network", async () => {
    const storage = memoryStorage();
    const result = await submitWaitlist({ ...validWaitlist, email: "not-an-email" }, { storage });
    expect(result).toMatchObject({ ok: false, code: "validation" });
    expect(storage.dump().size).toBe(0);
  });

  it("saves repeated preview submissions in the browser and labels preview mode", async () => {
    const storage = memoryStorage();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitWaitlist(validWaitlist, {
      storage,
      now: () => new Date("2026-12-23T10:00:00.000Z"),
    });
    expect(result).toEqual({ ok: true, mode: "preview" });
    expect(fetchMock).not.toHaveBeenCalled();
    const stored = JSON.parse(storage.getItem("muejam:waitlist-preview") ?? "[]") as unknown[];
    expect(stored).toHaveLength(1);

    const honeypot = await submitWaitlist(
      { ...validWaitlist, website: "https://spam.invalid" },
      { storage },
    );
    expect(honeypot).toEqual({ ok: true, mode: "preview", reference: "honeypot" });
    expect(JSON.parse(storage.getItem("muejam:waitlist-preview") ?? "[]")).toHaveLength(1);
  });

  it("posts to PUBLIC_WAITLIST_ENDPOINT and maps live failures", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 429 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const limited = await submitWaitlist(validWaitlist, {
      endpoint: "https://api.muejam.com/waitlist",
      storage: memoryStorage(),
    });
    expect(limited).toEqual({ ok: false, code: "rate_limited" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.muejam.com/waitlist",
      expect.objectContaining({ method: "POST", credentials: "omit" }),
    );
    const body = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(body).toMatchObject({
      email: "creator@example.com",
      role: "solo",
      intent: "updates",
    });
    expect(body).not.toHaveProperty("website");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    await expect(
      submitWaitlist(validWaitlist, {
        endpoint: "https://api.muejam.com/waitlist",
        storage: memoryStorage(),
      }),
    ).resolves.toEqual({ ok: false, code: "server_error" });
  });
});
