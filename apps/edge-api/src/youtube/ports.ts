import type { YouTubeChannelInfo, YouTubeOAuthConfig, YouTubeTokenExchangeResult } from "./oauth";
import type { YouTubeChunkProxyResult, YouTubeUploadMetadata } from "./upload-session";

export type YouTubePrivacyStatus = "private" | "unlisted" | "public";
export type YouTubeJobStatus = "pending" | "uploading" | "processing" | "published" | "failed";

export interface YouTubeChannelRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly channelId: string;
  readonly channelTitle: string;
  readonly thumbnailUrl: string | null;
  readonly encryptedRefreshToken: string;
  readonly encryptedAccessToken: string | null;
  readonly tokenExpiresAtMs: number | null;
  readonly scope: string | null;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface YouTubeChannelPublicDto {
  readonly id: string;
  readonly channelId: string;
  readonly channelTitle: string;
  readonly thumbnailUrl: string | null;
  readonly scope: string | null;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface YouTubePublishJobRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string | null;
  readonly channelId: string;
  readonly youtubeVideoId: string | null;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacyStatus: YouTubePrivacyStatus;
  readonly status: YouTubeJobStatus;
  readonly uploadProgressPct: number;
  readonly uploadSessionUrlEnc: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt: string | null;
}

export interface YouTubePublishJobPublicDto {
  readonly id: string;
  readonly projectId: string | null;
  readonly channelId: string;
  readonly youtubeVideoId: string | null;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacyStatus: YouTubePrivacyStatus;
  readonly status: YouTubeJobStatus;
  readonly uploadProgressPct: number;
  readonly errorMessage: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt: string | null;
}

export interface UpsertYouTubeChannelInput {
  readonly ownerId: string;
  readonly channelId: string;
  readonly channelTitle: string;
  readonly thumbnailUrl: string | null;
  readonly encryptedRefreshToken: string;
  readonly encryptedAccessToken: string | null;
  readonly tokenExpiresAtMs: number | null;
  readonly scope: string | null;
}

export interface CreateYouTubeJobInput {
  readonly ownerId: string;
  readonly projectId: string | null;
  readonly channelId: string;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacyStatus: YouTubePrivacyStatus;
  readonly uploadSessionUrlEnc: string;
}

export interface IYouTubeRepository {
  upsertChannel(input: UpsertYouTubeChannelInput): Promise<YouTubeChannelRecord>;
  listChannelsByOwner(ownerId: string): Promise<readonly YouTubeChannelRecord[]>;
  findChannelByOwner(ownerId: string, channelId: string): Promise<YouTubeChannelRecord | null>;
  disconnectChannel(ownerId: string, channelId: string): Promise<boolean>;

  createJob(input: CreateYouTubeJobInput): Promise<YouTubePublishJobRecord>;
  listJobsByOwner(ownerId: string): Promise<readonly YouTubePublishJobRecord[]>;
  findJobByIdForOwner(ownerId: string, jobId: string): Promise<YouTubePublishJobRecord | null>;
  updateJobProgress(
    ownerId: string,
    jobId: string,
    status: YouTubeJobStatus,
    uploadProgressPct: number,
  ): Promise<YouTubePublishJobRecord | null>;
  markJobCompleted(
    ownerId: string,
    jobId: string,
    youtubeVideoId: string,
    completedAt: string,
  ): Promise<YouTubePublishJobRecord | null>;
  markJobFailed(
    ownerId: string,
    jobId: string,
    errorMessage: string,
  ): Promise<YouTubePublishJobRecord | null>;
}

export interface IYouTubeApiClient {
  exchangeAuthCode(config: YouTubeOAuthConfig, code: string): Promise<YouTubeTokenExchangeResult>;
  fetchChannelInfo(accessToken: string): Promise<YouTubeChannelInfo>;
  initiateResumableUpload(accessToken: string, metadata: YouTubeUploadMetadata): Promise<string>;
  uploadChunk(params: {
    readonly uploadUrl: string;
    readonly chunkBytes: Uint8Array;
    readonly contentRange: string;
    readonly contentType: string;
  }): Promise<YouTubeChunkProxyResult>;
}

export function toPublicChannelDto(record: YouTubeChannelRecord): YouTubeChannelPublicDto {
  return {
    id: record.id,
    channelId: record.channelId,
    channelTitle: record.channelTitle,
    thumbnailUrl: record.thumbnailUrl,
    scope: record.scope,
    isActive: record.isActive,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toPublicJobDto(record: YouTubePublishJobRecord): YouTubePublishJobPublicDto {
  return {
    id: record.id,
    projectId: record.projectId,
    channelId: record.channelId,
    youtubeVideoId: record.youtubeVideoId,
    title: record.title,
    description: record.description,
    tags: record.tags,
    privacyStatus: record.privacyStatus,
    status: record.status,
    uploadProgressPct: record.uploadProgressPct,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  };
}
