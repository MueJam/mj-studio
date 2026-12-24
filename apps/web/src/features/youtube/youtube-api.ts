export interface PublicYouTubeChannel {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly thumbnailUrl: string | null;
  readonly isActive: boolean;
  readonly scope?: string | null;
}

export interface PublicYouTubeJob {
  readonly id: string;
  readonly channelId: string;
  readonly title: string;
  readonly privacyStatus: "private" | "unlisted" | "public";
  readonly status: string;
  readonly youtubeVideoId?: string | null;
  readonly errorMessage?: string | null;
  readonly createdAt?: string | null;
}

function sanitizeChannel(raw: Record<string, unknown>): PublicYouTubeChannel {
  return {
    channelId: String(raw.channelId ?? ""),
    channelTitle: String(raw.channelTitle ?? "YouTube Channel"),
    thumbnailUrl: typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : null,
    isActive: Boolean(raw.isActive ?? true),
    scope: typeof raw.scope === "string" ? raw.scope : null,
  };
}

function sanitizeJob(raw: Record<string, unknown>): PublicYouTubeJob {
  const privacy = raw.privacyStatus;
  return {
    id: String(raw.id ?? ""),
    channelId: String(raw.channelId ?? ""),
    title: String(raw.title ?? "Untitled upload"),
    privacyStatus:
      privacy === "public" || privacy === "unlisted" || privacy === "private" ? privacy : "private",
    status: String(raw.status ?? "queued"),
    youtubeVideoId: typeof raw.youtubeVideoId === "string" ? raw.youtubeVideoId : null,
    errorMessage: typeof raw.errorMessage === "string" ? raw.errorMessage : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
  };
}

export async function requestYouTubeAuthUrl(): Promise<string> {
  const response = await fetch("/api/youtube/auth", { credentials: "same-origin" });
  if (!response.ok) throw new Error("Failed to initiate YouTube OAuth.");
  const data = (await response.json()) as { authUrl?: unknown };
  if (typeof data.authUrl !== "string" || !data.authUrl.startsWith("https://")) {
    throw new Error("Invalid YouTube authorization URL.");
  }
  return data.authUrl;
}

export async function listYouTubeChannels(): Promise<readonly PublicYouTubeChannel[]> {
  const response = await fetch("/api/youtube/channels", { credentials: "same-origin" });
  if (!response.ok) throw new Error("Failed to load connected channels.");
  const data = (await response.json()) as { channels?: readonly Record<string, unknown>[] };
  return (data.channels ?? []).map(sanitizeChannel);
}

export async function disconnectYouTubeChannel(channelId: string): Promise<void> {
  const response = await fetch("/api/youtube/disconnect", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId }),
  });
  if (!response.ok) throw new Error("Failed to disconnect YouTube channel.");
}

export async function listYouTubeJobs(): Promise<readonly PublicYouTubeJob[]> {
  const response = await fetch("/api/youtube/jobs", { credentials: "same-origin" });
  if (!response.ok) throw new Error("Failed to load YouTube upload jobs.");
  const data = (await response.json()) as { jobs?: readonly Record<string, unknown>[] };
  return (data.jobs ?? []).map(sanitizeJob);
}
