import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

/** Minimal valid 1x1 PNG magic bytes + header for real binary round-trip assertions. */
export const TINY_PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082",
  "hex",
);

export interface AccountEdgeStub {
  readonly origin: string;
  setUnavailableMode(next: boolean): void;
  close(): Promise<void>;
}

interface StubState {
  unavailable: boolean;
  mfaEnabled: boolean;
  displayName: string;
  logoBytes: Buffer | null;
  avatarBytes: Buffer | null;
  kits: Record<string, unknown>[];
  channels: Record<string, unknown>[];
  jobs: Record<string, unknown>[];
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  hdrs: Record<string, string> = {},
): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...hdrs });
  res.end(JSON.stringify(body));
}

function sendPng(res: ServerResponse, buf: Buffer | null): void {
  if (buf === null) {
    sendJson(res, 404, {});
    return;
  }
  res.writeHead(200, {
    "content-type": "image/png",
    "cross-origin-resource-policy": "cross-origin",
  });
  res.end(buf);
}

async function readBuf(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return JSON.parse((await readBuf(req)).toString("utf8")) as Record<string, unknown>;
}

function hasPngMagic(buf: Buffer): boolean {
  return (
    buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  );
}

async function handleKitLogo(
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  if (method === "GET") {
    sendPng(res, s.logoBytes);
    return;
  }
  const buf = await readBuf(req);
  if (!hasPngMagic(buf)) sendJson(res, 400, { error: { code: "bad_magic" } });
  else {
    s.logoBytes = buf;
    sendJson(res, 200, { uploaded: true });
  }
}

async function handleKitItem(
  path: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  const id = path.split("/").pop() ?? "";
  const idx = s.kits.findIndex((k) => k.id === id);
  if (method === "DELETE") {
    if (idx !== -1) s.kits.splice(idx, 1);
    sendJson(res, 200, { deleted: true });
    return;
  }
  const existing = s.kits[idx];
  if (existing === undefined) {
    sendJson(res, 404, {});
    return;
  }
  const body = await readJson(req);
  s.kits[idx] = { ...existing, ...body };
  sendJson(res, 200, { brandKit: s.kits[idx] });
}

async function handleBrandKitCreate(
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  const body = await readJson(req);
  const kit = {
    id: `33333333-3333-4333-8333-${String(s.kits.length + 1).padStart(12, "0")}`,
    name: String(body.name ?? "New Kit"),
    hasLogo: false,
    fontsJson: body.fontsJson ?? {},
    paletteJson: body.paletteJson ?? {},
    captionPresetJson: body.captionPresetJson ?? {},
  };
  s.kits.push(kit);
  sendJson(res, 201, { brandKit: kit });
}

async function handleBrandKits(
  path: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<boolean> {
  if (!path.startsWith("/api/brand-kits")) return false;
  if (path === "/api/brand-kits" && method === "GET") {
    sendJson(
      res,
      s.unavailable ? 404 : 200,
      s.unavailable ? { error: "not_found" } : { brandKits: s.kits },
    );
    return true;
  }
  if (path === "/api/brand-kits" && method === "POST") {
    await handleBrandKitCreate(req, res, s);
    return true;
  }
  if (/^\/api\/brand-kits\/[^/]+\/logo$/.test(path)) {
    await handleKitLogo(method, req, res, s);
    return true;
  }
  await handleKitItem(path, method, req, res, s);
  return true;
}

async function handleYoutube(
  path: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<boolean> {
  if (!path.startsWith("/api/youtube/")) return false;
  if (s.unavailable) {
    sendJson(res, 404, {});
    return true;
  }
  if (path === "/api/youtube/channels") sendJson(res, 200, { channels: s.channels });
  else if (path === "/api/youtube/jobs") sendJson(res, 200, { jobs: s.jobs });
  else if (path === "/api/youtube/auth")
    sendJson(res, 200, { authUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=ok" });
  else if (path === "/api/youtube/disconnect" && method === "POST") {
    const body = await readJson(req);
    s.channels = s.channels.filter((c) => c.channelId !== body.channelId);
    sendJson(res, 200, { disconnected: true });
  } else sendJson(res, 404, {});
  return true;
}

async function handleMfa(
  path: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<boolean> {
  if (path === "/api/auth/mfa/enroll") {
    sendJson(res, 200, {
      secretBase32: "JBSWY3DPEHPK3PXP",
      otpauthUri:
        "otpauth://totp/Muejam:creator@muejam.studio?secret=JBSWY3DPEHPK3PXP&issuer=Muejam",
      issuer: "Muejam Studio",
    });
    return true;
  }
  if (path === "/api/auth/mfa/verify") {
    const body = await readJson(req);
    if (body.code !== "123456") sendJson(res, 401, { error: "invalid_mfa_code" });
    else {
      s.mfaEnabled = true;
      sendJson(res, 200, { verified: true, mfaEnabled: true });
    }
    return true;
  }
  return false;
}

async function handleAvatarUpload(
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<void> {
  if (method === "GET") {
    sendPng(res, s.avatarBytes);
    return;
  }
  const buf = await readBuf(req);
  if (!hasPngMagic(buf)) sendJson(res, 400, { error: { code: "bad_magic" } });
  else {
    s.avatarBytes = buf;
    sendJson(res, 200, { avatarUrl: "/api/profile/avatar" });
  }
}

async function handleProfile(
  path: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  s: StubState,
): Promise<boolean> {
  if (path === "/api/profile" && method === "PATCH") {
    const body = await readJson(req);
    if (typeof body.displayName === "string") s.displayName = body.displayName;
    sendJson(res, 200, { profile: { displayName: s.displayName } });
    return true;
  }
  if (path === "/api/profile/avatar") {
    await handleAvatarUpload(method, req, res, s);
    return true;
  }
  if (path === "/api/profile/change-password") {
    const body = await readJson(req);
    const pw = typeof body.newPassword === "string" ? body.newPassword : "";
    sendJson(res, pw.length >= 10 ? 200 : 400, { changed: true });
    return true;
  }
  return false;
}

async function handleAuth(path: string, res: ServerResponse, s: StubState): Promise<boolean> {
  if (path === "/api/auth/me") {
    sendJson(res, 200, {
      user: {
        id: "u-1",
        email: "creator@muejam.studio",
        displayName: s.displayName,
        name: s.displayName,
        emailVerified: true,
        mfaEnabled: s.mfaEnabled,
        avatarUrl: s.avatarBytes ? "/api/profile/avatar" : null,
        roles: ["user"],
      },
    });
    return true;
  }
  if (path === "/api/auth/logout") {
    sendJson(
      res,
      200,
      { success: true },
      { "set-cookie": "muejam_test_session=; Path=/; Max-Age=0" },
    );
    return true;
  }
  return false;
}

function handleBilling(path: string, res: ServerResponse): boolean {
  const routes: Readonly<Record<string, readonly [number, unknown]>> = {
    "/api/user/subscription": [200, { subscription: { planTier: "Creator", status: "active" } }],
    "/api/user/limits": [
      200,
      { planTier: "Creator", freeRunsUsedThisMonth: 4, freeRunsLimit: 20, availableCredits: 250 },
    ],
    "/api/usage": [
      200,
      {
        availableCredits: 250,
        reservedCredits: 10,
        freeRunsUsedThisMonth: 4,
        freeRunsLimit: 20,
        planTier: "Creator",
      },
    ],
    "/api/usage/history": [
      200,
      {
        entries: [
          {
            id: "led-1",
            status: "settled",
            deltaCredits: -15,
            provider: "voice",
            createdAt: "2026-12-02T10:00:00Z",
          },
        ],
      },
    ],
    "/api/user/shared-wallet": [
      200,
      { available: 250, reserved: 10, currency: "EGP", planTier: "Creator" },
    ],
    "/api/user/payments": [
      200,
      {
        payments: [
          {
            id: "inv-1",
            provider: "paymob",
            providerTxId: "tx-1",
            status: "paid",
            amountCents: 49900,
            currency: "EGP",
            deltaCredits: 500,
            createdAt: "2026-12-01T10:00:00Z",
          },
        ],
        manualSessions: [],
      },
    ],
  };
  const hit = routes[path];
  if (hit === undefined) return false;
  sendJson(res, hit[0], hit[1]);
  return true;
}

export async function startAccountEdgeStub(): Promise<AccountEdgeStub> {
  const state: StubState = {
    unavailable: false,
    mfaEnabled: false,
    displayName: "Youssef Creator",
    logoBytes: null,
    avatarBytes: null,
    kits: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Cairo Editorial",
        hasLogo: false,
        fontsJson: { primary: "IBM Plex Sans Arabic" },
        paletteJson: { primary: "#1A1916", accent: "#4C1D95", background: "#F5F2EB" },
        captionPresetJson: { style: "clean-bottom" },
      },
    ],
    channels: [
      {
        id: "ch-1",
        channelId: "UC_DEMO_123",
        channelTitle: "Muejam Channel",
        thumbnailUrl: null,
        scope: null,
        isActive: true,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ],
    jobs: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        projectId: null,
        channelId: "UC_DEMO_123",
        title: "Launch Explainer",
        description: "",
        tags: [],
        privacyStatus: "unlisted",
        status: "published",
        uploadProgressPct: 100,
        youtubeVideoId: "dQw4w9WgXcQ",
        errorMessage: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:05:00Z",
        completedAt: "2026-12-01T00:05:00Z",
      },
    ],
  };
  async function routeStubRequest(
    req: IncomingMessage,
    res: ServerResponse,
    state: StubState,
  ): Promise<void> {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const method = req.method ?? "GET";
    const handlers = [
      () => handleAuth(path, res, state),
      () => handleMfa(path, req, res, state),
      () => handleProfile(path, method, req, res, state),
      () => handleBrandKits(path, method, req, res, state),
      () => handleYoutube(path, method, req, res, state),
    ];
    for (const fn of handlers) {
      if (await fn()) return;
    }
    if (!handleBilling(path, res)) sendJson(res, 404, { error: "unhandled" });
  }

  const server = createServer((req, res) => {
    void routeStubRequest(req, res, state);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind account stub.");
  return {
    origin: `http://127.0.0.1:${addr.port}`,
    setUnavailableMode: (next) => {
      state.unavailable = next;
    },
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
