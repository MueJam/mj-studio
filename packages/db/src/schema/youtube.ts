import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./identity";
import { projects } from "./projects";

export const youtubeChannels = pgTable(
  "youtube_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    googleAccountId: text("google_account_id"),
    channelId: text("channel_id").notNull(),
    channelTitle: text("channel_title").notNull(),
    thumbnailUrl: text("thumbnail_url"),
    encryptedRefreshToken: text("encrypted_refresh_token").notNull(),
    encryptedAccessToken: text("encrypted_access_token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("youtube_channels_owner_channel_uidx").on(t.ownerId, t.channelId),
    index("youtube_channels_owner_idx").on(t.ownerId, t.isActive),
  ],
);

export const youtubePublishJobs = pgTable(
  "youtube_publish_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id"),
    channelId: text("channel_id").notNull(),
    youtubeVideoId: text("youtube_video_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    tagsJson: jsonb("tags_json").notNull().default([]),
    privacyStatus: text("privacy_status").notNull().default("private"),
    status: text("status").notNull().default("pending"),
    uploadProgressPct: integer("upload_progress_pct").notNull().default(0),
    uploadSessionUrlEnc: text("upload_session_url_enc"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("youtube_publish_jobs_owner_idx").on(t.ownerId, t.createdAt),
    index("youtube_publish_jobs_project_owner_idx").on(t.projectId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "youtube_publish_jobs_project_owner_fk",
    }),
    check("yt_jobs_privacy_chk", sql`${t.privacyStatus} IN ('private', 'unlisted', 'public')`),
    check(
      "yt_jobs_status_chk",
      sql`${t.status} IN ('pending', 'uploading', 'processing', 'published', 'failed')`,
    ),
    check(
      "yt_jobs_progress_chk",
      sql`${t.uploadProgressPct} >= 0 AND ${t.uploadProgressPct} <= 100`,
    ),
  ],
);
