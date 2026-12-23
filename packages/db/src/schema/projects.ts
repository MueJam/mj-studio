import { sql } from "drizzle-orm";
import {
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
import { assetMediaTypeEnum, colorSpaceEnum } from "./enums";
import { users, workspaces } from "./identity";
import { bytea, safeBigintInt53 } from "./types";

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    timelineRev: safeBigintInt53("timeline_rev").notNull().default(0),
    docHash: bytea("doc_hash"),
    fpsNum: integer("fps_num").notNull(),
    fpsDen: integer("fps_den").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    colorSpace: colorSpaceEnum("color_space").notNull().default("rec709"),
    audioSampleRate: integer("audio_sample_rate").notNull().default(48_000),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("projects_owner_id_idx").on(t.ownerId),
    index("projects_workspace_id_idx").on(t.workspaceId),
    index("projects_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    // Composite unique targets enforce cross-tenant integrity on child tables.
    unique("projects_id_owner_uidx").on(t.id, t.ownerId),
    unique("projects_id_owner_workspace_uidx").on(t.id, t.ownerId, t.workspaceId),
    foreignKey({
      columns: [t.workspaceId, t.ownerId],
      foreignColumns: [workspaces.id, workspaces.ownerId],
      name: "projects_workspace_owner_fk",
    }).onDelete("cascade"),
    check("projects_fps_pos_chk", sql`${t.fpsNum} >= 1 AND ${t.fpsDen} >= 1`),
    check("projects_dims_pos_chk", sql`${t.width} >= 1 AND ${t.height} >= 1`),
    check("projects_timeline_rev_nonneg_chk", sql`${t.timelineRev} >= 0`),
    check(
      "projects_audio_sample_rate_chk",
      sql`${t.audioSampleRate} IN (44100, 48000, 88200, 96000, 176400, 192000)`,
    ),
    check(
      "projects_doc_hash_len_chk",
      sql`${t.docHash} IS NULL OR octet_length(${t.docHash}) = 32`,
    ),
  ],
);

export const projectTxLog = pgTable(
  "project_tx_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    rev: safeBigintInt53("rev").notNull(),
    txId: uuid("tx_id").notNull().unique(),
    opsCbor: bytea("ops_cbor").notNull(),
    provenanceJson: jsonb("provenance_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("project_tx_log_project_rev_uidx").on(t.projectId, t.rev),
    index("project_tx_log_project_id_idx").on(t.projectId),
    check("project_tx_log_rev_pos_chk", sql`${t.rev} >= 1`),
  ],
);

export const projectAssets = pgTable(
  "project_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sha256: text("sha256").notNull(),
    r2Key: text("r2_key").notNull(),
    mediaType: assetMediaTypeEnum("media_type").notNull(),
    durationFlicks: safeBigintInt53("duration_flicks"),
    masterW: integer("master_w"),
    masterH: integer("master_h"),
    sizeBytes: safeBigintInt53("size_bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Tenant-scoped uniqueness eliminates cross-tenant hash-oracle disclosure.
    unique("project_assets_owner_project_sha_uidx").on(t.ownerId, t.projectId, t.sha256),
    index("project_assets_owner_id_idx").on(t.ownerId),
    index("project_assets_project_owner_idx").on(t.projectId, t.ownerId),
    // Composite FK guarantees an owner cannot attach assets to another user's project.
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "project_assets_project_owner_fk",
    }).onDelete("cascade"),
    check("project_assets_sha256_hex_chk", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("project_assets_size_nonneg_chk", sql`${t.sizeBytes} >= 0`),
    check(
      "project_assets_dims_by_type_chk",
      sql`(${t.mediaType} = 'audio' AND ${t.masterW} IS NULL AND ${t.masterH} IS NULL) OR (${t.mediaType} IN ('video', 'image', 'vector') AND ${t.masterW} IS NOT NULL AND ${t.masterH} IS NOT NULL AND ${t.masterW} >= 1 AND ${t.masterH} >= 1)`,
    ),
    check(
      "project_assets_duration_by_type_chk",
      sql`(${t.mediaType} IN ('video', 'audio') AND ${t.durationFlicks} IS NOT NULL AND ${t.durationFlicks} >= 1) OR (${t.mediaType} IN ('image', 'vector') AND (${t.durationFlicks} IS NULL OR ${t.durationFlicks} >= 1))`,
    ),
  ],
);
