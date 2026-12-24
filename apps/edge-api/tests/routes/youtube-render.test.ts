import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import type { IProjectsRepository, ProjectDto } from "../../src/routes/projects";
import {
  FLICKS_PER_SECOND,
  type IRenderWorkerPort,
  registerRenderRoutes,
} from "../../src/routes/render";
import { registerYouTubeRoutes, YOUTUBE_PUBLIC_ROUTES } from "../../src/routes/youtube";
import type {
  IYouTubeRepository,
  YouTubeChannelRecord,
  YouTubePublishJobRecord,
} from "../../src/youtube/ports";
import { createYouTubeTokenVault, parseTokenEnvelopeKeyId } from "../../src/youtube/token-crypto";
import { validateYouTubeUploadUrl } from "../../src/youtube/upload-session";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  deterministicKeyBytes,
  TEST_APP_ORIGIN,
} from "../security/helpers";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "99999999-9999-4999-8999-999999999999";
const PROJECT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STATE_SECRET = "test-youtube-hmac-secret-at-least-32-chars";
const NOW_ISO = "2026-12-24T12:00:00.000Z";

function createInMemoryYouTubeRepo(): IYouTubeRepository & {
  channels: YouTubeChannelRecord[];
  jobs: YouTubePublishJobRecord[];
} {
  const channels: YouTubeChannelRecord[] = [];
  const jobs: YouTubePublishJobRecord[] = [];
  const patch = (ownerId: string, id: string, p: Partial<YouTubePublishJobRecord>) => {
    const i = jobs.findIndex((j) => j.ownerId === ownerId && j.id === id);
    const cur = jobs[i];
    if (i < 0 || !cur) return null;
    jobs[i] = { ...cur, ...p };
    return jobs[i] ?? null;
  };
  return {
    channels,
    jobs,
    async upsertChannel(input) {
      const i = channels.findIndex(
        (c) => c.ownerId === input.ownerId && c.channelId === input.channelId,
      );
      const id = channels[i]?.id ?? crypto.randomUUID();
      const rec = { id, ...input, isActive: true, createdAt: NOW_ISO, updatedAt: NOW_ISO };
      if (i >= 0) channels[i] = rec;
      else channels.push(rec);
      return rec;
    },
    listChannelsByOwner: async (o) => channels.filter((c) => c.ownerId === o && c.isActive),
    findChannelByOwner: async (o, ch) =>
      channels.find((c) => c.ownerId === o && c.channelId === ch && c.isActive) ?? null,
    async disconnectChannel(o, ch) {
      const i = channels.findIndex((c) => c.ownerId === o && c.channelId === ch && c.isActive);
      const cur = channels[i];
      if (i < 0 || !cur) return false;
      channels[i] = { ...cur, isActive: false };
      return true;
    },
    async createJob(input) {
      const rec: YouTubePublishJobRecord = {
        id: crypto.randomUUID(),
        ...input,
        youtubeVideoId: null,
        status: "pending",
        uploadProgressPct: 0,
        errorMessage: null,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
        completedAt: null,
      };
      jobs.push(rec);
      return rec;
    },
    listJobsByOwner: async (o) => jobs.filter((j) => j.ownerId === o),
    findJobByIdForOwner: async (o, id) => jobs.find((j) => j.ownerId === o && j.id === id) ?? null,
    updateJobProgress: async (o, id, status, pct) =>
      patch(o, id, { status, uploadProgressPct: pct }),
    markJobCompleted: async (o, id, vid, at) =>
      patch(o, id, {
        status: "published",
        youtubeVideoId: vid,
        uploadProgressPct: 100,
        completedAt: at,
      }),
    markJobFailed: async (o, id, msg) => patch(o, id, { status: "failed", errorMessage: msg }),
  };
}

function fakeProject(ownerId: string, id: string): ProjectDto {
  return {
    id,
    ownerId,
    workspaceId: "ws-1",
    title: "Demo",
    timelineRev: 1,
    width: 1920,
    height: 1080,
    fpsNum: 30,
    fpsDen: 1,
    colorSpace: "rec709",
    audioSampleRate: 48000,
    updatedAt: NOW_ISO,
  };
}

function req(
  method: string,
  path: string,
  cookie?: string,
  body?: unknown,
  extra?: Record<string, string>,
): Request {
  const headers: Record<string, string> = { origin: TEST_APP_ORIGIN, ...(extra ?? {}) };
  if (cookie) headers.cookie = cookie;
  const init: RequestInit = { method, headers };
  if (body instanceof Uint8Array) {
    const copy = new Uint8Array(body.byteLength);
    copy.set(body);
    init.body = copy.buffer;
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request(`${TEST_APP_ORIGIN}${path}`, init);
}

describe("YouTube token crypto & SSRF URL policy", () => {
  it("round-trips AES-256-GCM envelope and rejects tampered/cross-user decryption", async () => {
    const vault = await createYouTubeTokenVault({
      activeKeyId: "k1",
      keys: { k1: deterministicKeyBytes(0x41), k2: deterministicKeyBytes(0x42) },
    });
    const ctx = { userId: USER_A, scopeId: "UC123456", purpose: "refresh_token" as const };
    const env = await vault.encrypt("1//secret-refresh-token", ctx);
    expect(env).not.toContain("secret-refresh-token");
    expect(parseTokenEnvelopeKeyId(env)).toBe("k1");
    expect(await vault.decrypt(env, ctx)).toBe("1//secret-refresh-token");
    await expect(vault.decrypt(env, { ...ctx, userId: USER_B })).rejects.toThrow();
    await expect(vault.decrypt(env, { ...ctx, purpose: "access_token" })).rejects.toThrow();
    await expect(
      vault.decrypt(`${env.slice(0, -1)}${env.endsWith("A") ? "B" : "A"}`, ctx),
    ).rejects.toThrow();
    expect(parseTokenEnvelopeKeyId("bad-format")).toBeNull();
  });

  it("allows only Google YouTube upload HTTPS hosts without ports or credentials", () => {
    expect(
      validateYouTubeUploadUrl("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=a")
        .hostname,
    ).toBe("www.googleapis.com");
    expect(validateYouTubeUploadUrl("https://upload.youtube.com/resumable/123").hostname).toBe(
      "upload.youtube.com",
    );
    for (const bad of [
      "http://www.googleapis.com/upload/youtube/v3/videos",
      "https://evil.example/upload",
      "https://127.0.0.1/upload",
      "https://localhost/upload",
      "https://user:pass@www.googleapis.com/upload",
      "https://www.googleapis.com:8443/upload",
    ]) {
      expect(() => validateYouTubeUploadUrl(bad)).toThrow();
    }
  });
});

function mockYouTubeFetch(input: string, loc: string, omitRefreshToken: boolean): Response {
  if (input.includes("oauth2.googleapis.com/token")) {
    return Response.json({
      access_token: "ya29.fake-access",
      ...(omitRefreshToken ? {} : { refresh_token: "1//fake-refresh" }),
      expires_in: 3600,
      scope: "https://www.googleapis.com/auth/youtube.upload",
    });
  }
  if (input.includes("youtube/v3/channels")) {
    return Response.json({ items: [{ id: "UCchannel123", snippet: { title: "Muejam" } }] });
  }
  if (input.includes("uploadType=resumable")) {
    return new Response(null, { status: 200, headers: { location: loc } });
  }
  return new Response(null, { status: 308, headers: { range: "bytes=0-3" } });
}

describe("YouTube OAuth, resumable upload proxy & Render routes", () => {
  async function setup(opts?: {
    uploadLocation?: string;
    omitRefreshToken?: boolean;
    renderWorker?: IRenderWorkerPort;
    consumeNonce?: (nonce: string, expiresAtMs: number) => Promise<boolean>;
  }) {
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({
      config: secCfg,
      extraPublicRoutes: [...YOUTUBE_PUBLIC_ROUTES],
      nowFn: clock.now,
    });
    const repo = createInMemoryYouTubeRepo();
    const tokenVault = await createYouTubeTokenVault({
      activeKeyId: "k1",
      keys: { k1: deterministicKeyBytes(0x77) },
    });
    const fetchCalls: Array<{ url: string; redirect: RequestRedirect | undefined }> = [];
    const loc = opts?.uploadLocation ?? "https://www.googleapis.com/upload/youtube/v3/videos?id=ok";
    registerYouTubeRoutes(app, {
      oauthConfig: {
        clientId: "yt-client",
        clientSecret: "yt-secret",
        redirectUri: `${TEST_APP_ORIGIN}/api/youtube/callback`,
        stateSigningSecret: STATE_SECRET,
      },
      repo,
      tokenVault,
      nowFn: clock.now,
      ...(opts?.consumeNonce ? { consumeNonce: opts.consumeNonce } : {}),
      fetchFn: async (input, init) => {
        fetchCalls.push({ url: input, redirect: init.redirect });
        return mockYouTubeFetch(input, loc, Boolean(opts?.omitRefreshToken));
      },
    });
    const projectsRepo: Pick<IProjectsRepository, "findByIdForOwner"> = {
      findByIdForOwner: async (o, id) =>
        o === USER_A && id === PROJECT_A ? fakeProject(o, id) : null,
    };
    registerRenderRoutes(app, {
      projectsRepo,
      nowFn: clock.now,
      ...(opts?.renderWorker ? { renderWorker: opts.renderWorker } : {}),
    });
    const cookieA = await createAccessCookieHeader(secCfg, { sub: USER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: USER_B, nowMs: clock.now() });
    const getState = async () =>
      (
        (await (await app.fetch(req("GET", "/api/youtube/auth", cookieA))).json()) as {
          state: string;
        }
      ).state;
    return { app, clock, repo, fetchCalls, cookieA, cookieB, secCfg, getState };
  }

  it("fails closed with 401 for unauthenticated requests on all endpoints", async () => {
    const { app } = await setup();
    const cases: Array<[string, string]> = [
      ["GET", "/api/youtube/auth"],
      ["GET", "/api/youtube/callback?state=x&code=y"],
      ["GET", "/api/youtube/channels"],
      ["DELETE", "/api/youtube/channels/UC123"],
      ["POST", "/api/youtube/disconnect"],
      ["GET", "/api/youtube/jobs"],
      ["POST", "/api/youtube/upload-init"],
      ["PUT", "/api/youtube/upload-chunk"],
      ["POST", "/api/youtube/upload-complete"],
      ["POST", "/api/youtube/upload-failed"],
      ["POST", "/api/render"],
      ["POST", "/api/remotion/render"],
    ];
    for (const [m, p] of cases) expect((await app.fetch(req(m, p))).status, `${m} ${p}`).toBe(401);
  });

  it("rejects tampered, expired, and cross-user OAuth states fail-closed", async () => {
    const { app, clock, cookieA, cookieB, secCfg, getState } = await setup();
    const state = await getState();
    const bad = `${state.slice(0, -1)}${state.endsWith("A") ? "B" : "A"}`;
    const cb = (s: string, c: string) =>
      app.fetch(req("GET", `/api/youtube/callback?state=${s}&code=c`, c));
    expect((await cb(bad, cookieA)).status).toBe(400);
    expect((await cb(state, cookieB)).status).toBe(403);
    clock.advance(11 * 60 * 1_000);
    const later = await createAccessCookieHeader(secCfg, { sub: USER_A, nowMs: clock.now() });
    expect((await cb(state, later)).status).toBe(400);
  });

  it("completes OAuth, encrypts tokens, proxies chunks, redacts errors & isolates tenants", async () => {
    const { app, repo, fetchCalls, cookieA, cookieB, getState } = await setup();
    const cbRes = await app.fetch(
      req("GET", `/api/youtube/callback?state=${await getState()}&code=ok`, cookieA),
    );
    expect(cbRes.status).toBe(200);
    const cbJson = JSON.stringify(await cbRes.json());
    expect(cbJson).not.toMatch(/fake-refresh|fake-access|encryptedRefreshToken/);
    expect(repo.channels[0]?.encryptedRefreshToken).not.toContain("fake-refresh");

    expect(await (await app.fetch(req("GET", "/api/youtube/channels", cookieB))).json()).toEqual({
      channels: [],
    });
    expect(
      (await app.fetch(req("DELETE", "/api/youtube/channels/UCchannel123", cookieB))).status,
    ).toBe(404);

    const init = await app.fetch(
      req("POST", "/api/youtube/upload-init", cookieA, {
        channelId: "UCchannel123",
        title: "Demo",
        totalBytes: 8,
        contentType: "video/mp4",
      }),
    );
    expect(init.status).toBe(201);
    const { job } = (await init.json()) as { job: { id: string } };
    expect(
      (
        await app.fetch(
          req("POST", "/api/youtube/upload-complete", cookieB, {
            jobId: job.id,
            youtubeVideoId: "abc12345",
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await app.fetch(
          req("POST", "/api/youtube/upload-failed", cookieB, { jobId: job.id, errorMessage: "e" }),
        )
      ).status,
    ).toBe(404);

    await expect(
      (await app.fetch(req("GET", "/api/youtube/jobs", cookieB))).json(),
    ).resolves.toEqual({ jobs: [] });
    const putChunk = (c: string, bytes: Uint8Array) =>
      app.fetch(
        req("PUT", "/api/youtube/upload-chunk", c, bytes, {
          "x-youtube-job-id": job.id,
          "content-range": "bytes 0-3/8",
          "content-type": "video/mp4",
        }),
      );
    expect((await putChunk(cookieB, new Uint8Array([1, 2, 3, 4]))).status).toBe(404);
    expect((await putChunk(cookieA, new Uint8Array([1, 2]))).status).toBe(400);
    expect((await putChunk(cookieA, new Uint8Array([1, 2, 3, 4]))).status).toBe(308);
    expect(fetchCalls.every((c) => c.redirect === "error")).toBe(true);

    const fail = await app.fetch(
      req("POST", "/api/youtube/upload-failed", cookieA, {
        jobId: job.id,
        errorMessage: "Failed with Bearer ya29.secret_tok and 1//refresh_tok",
      }),
    );
    expect(((await fail.json()) as { job: { errorMessage: string } }).job.errorMessage).not.toMatch(
      /ya29\.secret_tok|1\/\/refresh_tok/,
    );
    expect(
      (
        await app.fetch(
          req("POST", "/api/youtube/disconnect", cookieA, { channelId: "UCchannel123" }),
        )
      ).status,
    ).toBe(200);
  });

  it("fails closed when refresh_token is omitted and rejects replayed nonces", async () => {
    const seen = new Set<string>();
    const { app, repo, cookieA, getState } = await setup({
      omitRefreshToken: true,
      consumeNonce: async (n) => {
        if (seen.has(n)) return false;
        seen.add(n);
        return true;
      },
    });
    const state = await getState();
    const res = await app.fetch(
      req("GET", `/api/youtube/callback?state=${state}&code=ok`, cookieA),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "missing_refresh_token" } });
    expect(repo.channels).toHaveLength(0);
    expect(
      (await app.fetch(req("GET", `/api/youtube/callback?state=${state}&code=ok`, cookieA))).status,
    ).toBe(409);
  });

  it("blocks SSRF upload Location headers returned by upstream", async () => {
    const { app, cookieA, getState } = await setup({
      uploadLocation: "https://evil.attacker.test/steal",
    });
    await app.fetch(req("GET", `/api/youtube/callback?state=${await getState()}&code=ok`, cookieA));
    const res = await app.fetch(
      req("POST", "/api/youtube/upload-init", cookieA, {
        channelId: "UCchannel123",
        title: "Bad",
        totalBytes: 100,
      }),
    );
    expect(res.status).toBe(502);
  });

  it("validates Render payloads, returns T-018 WebCodecs plan & dispatches to worker port", async () => {
    const payload = {
      projectId: PROJECT_A,
      widthPx: 1920,
      heightPx: 1080,
      fpsNum: 30,
      fpsDen: 1,
      durationFlicks: FLICKS_PER_SECOND * 5,
    };
    const { app, cookieA, cookieB } = await setup();
    expect((await app.fetch(req("POST", "/api/render", cookieB, payload))).status).toBe(404);
    expect(
      (
        await app.fetch(
          req("POST", "/api/render", cookieA, { ...payload, startFlicks: 100, endFlicks: 50 }),
        )
      ).status,
    ).toBe(400);
    const planJson = (await (
      await app.fetch(req("POST", "/api/render", cookieA, payload))
    ).json()) as { plan: unknown };
    expect(planJson.plan).toMatchObject({
      mode: "client_webcodecs",
      target: "T-018",
      estimatedFrameCount: 150,
    });

    const dispatched: string[] = [];
    const w = await setup({
      renderWorker: {
        dispatchRender: async ({ ownerId }) => {
          dispatched.push(ownerId);
          return { jobId: "render-job-1", status: "queued" };
        },
      },
    });
    expect(
      (await w.app.fetch(req("POST", "/api/remotion/render", w.cookieA, payload))).status,
    ).toBe(202);
    expect(dispatched).toEqual([USER_A]);
  });
});
