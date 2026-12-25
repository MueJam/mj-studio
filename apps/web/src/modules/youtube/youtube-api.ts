export interface YoutubeChannelDto {
  readonly channelId: string;
  readonly title: string;
  readonly avatarUrl: string | null;
  readonly isActive: boolean;
}

export type YoutubeJobStatus =
  | "pending"
  | "uploading"
  | "processing"
  | "published"
  | "completed"
  | "failed";

export interface YoutubeJobDto {
  readonly id: string;
  readonly channelId: string;
  readonly title: string;
  readonly privacyStatus: "private" | "unlisted" | "public";
  readonly status: YoutubeJobStatus;
  readonly youtubeVideoId: string | null;
  readonly errorMessage: string | null;
  readonly uploadProgressPct: number | null;
  readonly bytesUploaded: number | null;
  readonly totalBytes: number | null;
}

export type YoutubeLoadOutcome =
  | {
      readonly status: "ok";
      readonly channels: readonly YoutubeChannelDto[];
      readonly jobs: readonly YoutubeJobDto[];
    }
  | { readonly status: "unavailable" }
  | { readonly status: "error"; readonly httpStatus: number };

const SECRET_PATTERN =
  /(?:ya29\.[A-Za-z0-9._-]+|1\/\/[A-Za-z0-9._-]+|Bearer\s+\S+|client_secret=[^&\s]+)/gi;

function isUnavailable(status: number): boolean {
  return status === 404 || status === 501 || status === 503;
}

/** Strict Google OAuth redirect validator blocking userinfo/port/protocol spoofing. */
export function isSafeYouTubeAuthUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "accounts.google.com" &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.port === ""
    );
  } catch {
    return false;
  }
}

export function isSafeHttpsImageUrl(raw: string | null): raw is string {
  if (raw === null || raw.trim().length === 0) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && parsed.username === "" && parsed.password === "";
  } catch {
    return false;
  }
}

export function sanitizeJobError(raw: string | null): string | null {
  if (raw === null || raw.trim().length === 0) return null;
  return raw.replace(SECRET_PATTERN, "[redacted]").slice(0, 200);
}

/** Safe lookup for untrusted OAuth `?error=` query codes (blocks prototype properties). */
export function mapOAuthErrorCode(
  errCode: string,
  oauthErrors: Readonly<Record<string, string>>,
  fallback: string,
): string {
  return Object.hasOwn(oauthErrors, errCode) ? (oauthErrors[errCode] ?? fallback) : fallback;
}

function normalizeChannel(raw: Record<string, unknown>): YoutubeChannelDto | null {
  const channelId = typeof raw.channelId === "string" ? raw.channelId : "";
  if (channelId.length === 0) return null;
  const rawTitle = raw.channelTitle ?? raw.title;
  const title = typeof rawTitle === "string" && rawTitle.trim().length > 0 ? rawTitle : channelId;
  const rawThumb = raw.thumbnailUrl ?? raw.avatarUrl;
  const avatarUrl = typeof rawThumb === "string" && isSafeHttpsImageUrl(rawThumb) ? rawThumb : null;
  return { channelId, title, avatarUrl, isActive: raw.isActive !== false };
}

function parsePrivacy(v: unknown): YoutubeJobDto["privacyStatus"] {
  return v === "public" || v === "unlisted" ? v : "private";
}

function parseJobStatus(v: unknown): YoutubeJobStatus {
  if (
    v === "uploading" ||
    v === "processing" ||
    v === "published" ||
    v === "completed" ||
    v === "failed"
  ) {
    return v;
  }
  return "pending";
}

function optStr(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function optNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function normalizeJob(raw: Record<string, unknown>): YoutubeJobDto | null {
  if (typeof raw.id !== "string" || typeof raw.title !== "string") return null;
  return {
    id: raw.id,
    channelId: typeof raw.channelId === "string" ? raw.channelId : "",
    title: raw.title,
    privacyStatus: parsePrivacy(raw.privacyStatus),
    status: parseJobStatus(raw.status),
    youtubeVideoId: optStr(raw.youtubeVideoId),
    errorMessage: sanitizeJobError(optStr(raw.errorMessage)),
    uploadProgressPct: optNum(raw.uploadProgressPct),
    bytesUploaded: optNum(raw.bytesUploaded),
    totalBytes: optNum(raw.totalBytes),
  };
}

export async function fetchYoutubeOverview(): Promise<YoutubeLoadOutcome> {
  try {
    const [chRes, jobRes] = await Promise.all([
      fetch("/api/youtube/channels", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/youtube/jobs", { credentials: "same-origin", cache: "no-store" }),
    ]);
    if (isUnavailable(chRes.status) || isUnavailable(jobRes.status)) {
      return { status: "unavailable" };
    }
    if (!chRes.ok || !jobRes.ok) {
      return { status: "error", httpStatus: !chRes.ok ? chRes.status : jobRes.status };
    }
    const chJson = (await chRes.json()) as { channels?: unknown };
    const jobJson = (await jobRes.json()) as { jobs?: unknown };
    const channels = (Array.isArray(chJson.channels) ? chJson.channels : [])
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
      .map(normalizeChannel)
      .filter((x): x is YoutubeChannelDto => x !== null);
    const jobs = (Array.isArray(jobJson.jobs) ? jobJson.jobs : [])
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
      .map(normalizeJob)
      .filter((x): x is YoutubeJobDto => x !== null);
    return { status: "ok", channels, jobs };
  } catch {
    return { status: "error", httpStatus: 0 };
  }
}

export async function startYoutubeAuth(): Promise<
  | { readonly ok: true; readonly authUrl: string }
  | { readonly ok: false; readonly reason: "unsafe_url" | "unavailable" | "error" }
> {
  try {
    const res = await fetch("/api/youtube/auth", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (isUnavailable(res.status)) return { ok: false, reason: "unavailable" };
    if (!res.ok) return { ok: false, reason: "error" };
    const json = (await res.json()) as { authUrl?: unknown; url?: unknown };
    const candidate =
      typeof json.authUrl === "string"
        ? json.authUrl
        : typeof json.url === "string"
          ? json.url
          : "";
    if (!isSafeYouTubeAuthUrl(candidate)) return { ok: false, reason: "unsafe_url" };
    return { ok: true, authUrl: candidate };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function disconnectYoutubeChannel(channelId: string): Promise<boolean> {
  try {
    const res = await fetch("/api/youtube/disconnect", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channelId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
