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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./identity";
import { projectAssets, projects } from "./projects";
import { safeBigintInt53 } from "./types";

export const projectFolders = pgTable(
  "project_folders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    colorToken: text("color_token").notNull().default("amber"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("project_folders_id_owner_uidx").on(t.id, t.ownerId),
    index("project_folders_owner_idx").on(t.ownerId),
  ],
);

export const projectBlocks = pgTable(
  "project_blocks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockIndex: integer("block_index").notNull(),
    title: text("title").notNull().default(""),
    contentJson: jsonb("content_json").notNull().default({}),
    voiceId: text("voice_id"),
    audioAssetId: uuid("audio_asset_id"),
    durationFlicks: safeBigintInt53("duration_flicks"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("project_blocks_project_index_uidx").on(t.projectId, t.blockIndex),
    index("project_blocks_owner_idx").on(t.ownerId),
    index("project_blocks_project_owner_idx").on(t.projectId, t.ownerId),
    index("project_blocks_audio_asset_owner_idx").on(t.audioAssetId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "project_blocks_project_owner_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.audioAssetId, t.ownerId],
      foreignColumns: [projectAssets.id, projectAssets.ownerId],
      name: "project_blocks_audio_asset_owner_fk",
    }),
    check("project_blocks_idx_chk", sql`${t.blockIndex} >= 0`),
    check("project_blocks_dur_chk", sql`${t.durationFlicks} IS NULL OR ${t.durationFlicks} >= 1`),
  ],
);

export const templates = pgTable(
  "templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("general"),
    isPublic: boolean("is_public").notNull().default(false),
    snapshotJson: jsonb("snapshot_json").notNull().default({}),
    thumbnailR2Key: text("thumbnail_r2_key"),
    useCount: integer("use_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("templates_owner_idx").on(t.ownerId, t.updatedAt),
    index("templates_public_idx").on(t.isPublic, t.updatedAt).where(sql`${t.isPublic} = true`),
    check("templates_use_count_chk", sql`${t.useCount} >= 0`),
  ],
);

export const aiToolGenerations = pgTable(
  "ai_tool_generations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id"),
    toolId: text("tool_id").notNull(),
    title: text("title").notNull().default(""),
    status: text("status").notNull().default("completed"),
    inputJson: jsonb("input_json").notNull().default({}),
    outputJson: jsonb("output_json").notNull().default({}),
    assetUrlsJson: jsonb("asset_urls_json").notNull().default([]),
    creditsUsed: integer("credits_used").notNull().default(0),
    provider: text("provider"),
    model: text("model"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_tool_generations_owner_idx").on(t.ownerId),
    index("ai_tool_generations_owner_tool_idx")
      .on(t.ownerId, t.toolId, t.createdAt)
      .where(sql`${t.archivedAt} IS NULL`),
    index("ai_tool_generations_project_owner_idx").on(t.projectId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "ai_tool_generations_project_owner_fk",
    }),
    check(
      "ai_tool_gen_status_chk",
      sql`${t.status} IN ('queued', 'processing', 'completed', 'failed')`,
    ),
    check("ai_tool_gen_credits_chk", sql`${t.creditsUsed} >= 0`),
  ],
);

export const aiGenerationJobs = pgTable(
  "ai_generation_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobType: text("job_type").notNull().default("ai_director"),
    status: text("status").notNull().default("queued"),
    stage: text("stage").notNull().default("understanding"),
    progressPct: integer("progress_pct").notNull().default(0),
    prompt: text("prompt").notNull(),
    configJson: jsonb("config_json").notNull().default({}),
    resultJson: jsonb("result_json"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    workerId: text("worker_id"),
    workerLeaseAt: timestamp("worker_lease_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    unique("ai_generation_jobs_id_owner_uidx").on(t.id, t.ownerId),
    index("ai_generation_jobs_owner_idx").on(t.ownerId, t.createdAt),
    index("ai_generation_jobs_project_owner_idx").on(t.projectId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "ai_generation_jobs_project_owner_fk",
    }).onDelete("cascade"),
    check(
      "ai_gen_jobs_type_chk",
      sql`${t.jobType} IN ('ai_director', 'studio_director', 'tool_job')`,
    ),
    check(
      "ai_gen_jobs_status_chk",
      sql`${t.status} IN ('queued', 'running', 'waiting_provider', 'saving', 'completed', 'partial', 'failed', 'cancel_requested', 'cancelled')`,
    ),
    check("ai_gen_jobs_progress_chk", sql`${t.progressPct} >= 0 AND ${t.progressPct} <= 100`),
  ],
);

export const aiGenerationOutputs = pgTable(
  "ai_generation_outputs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    outputKind: text("output_kind").notNull(),
    assetId: uuid("asset_id"),
    payloadJson: jsonb("payload_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_generation_outputs_owner_idx").on(t.ownerId),
    index("ai_generation_outputs_job_owner_idx").on(t.jobId, t.ownerId),
    index("ai_generation_outputs_asset_owner_idx").on(t.assetId, t.ownerId),
    foreignKey({
      columns: [t.jobId, t.ownerId],
      foreignColumns: [aiGenerationJobs.id, aiGenerationJobs.ownerId],
      name: "ai_generation_outputs_job_owner_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.assetId, t.ownerId],
      foreignColumns: [projectAssets.id, projectAssets.ownerId],
      name: "ai_generation_outputs_asset_owner_fk",
    }),
  ],
);

export const creationProductionJobs = pgTable(
  "creation_production_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobType: text("job_type").notNull(),
    status: text("status").notNull().default("queued"),
    idempotencyKey: text("idempotency_key"),
    currentStepKey: text("current_step_key"),
    progressPct: integer("progress_pct").notNull().default(0),
    stepsJson: jsonb("steps_json").notNull().default([]),
    inputPayloadJson: jsonb("input_payload_json").notNull().default({}),
    checkpointJson: jsonb("checkpoint_json"),
    resultSummaryJson: jsonb("result_summary_json"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    retryCount: integer("retry_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("creation_production_jobs_owner_idx").on(t.ownerId, t.createdAt),
    index("creation_production_jobs_project_owner_idx").on(t.projectId, t.ownerId),
    uniqueIndex("creation_production_jobs_project_idem_uidx")
      .on(t.projectId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "creation_production_jobs_project_owner_fk",
    }).onDelete("cascade"),
    check("creation_jobs_type_chk", sql`${t.jobType} IN ('creative_analysis', 'video_production')`),
    check(
      "creation_jobs_status_chk",
      sql`${t.status} IN ('queued', 'running', 'completed', 'failed', 'cancel_requested', 'cancelled')`,
    ),
    check("creation_jobs_progress_chk", sql`${t.progressPct} >= 0 AND ${t.progressPct} <= 100`),
    check("creation_jobs_retry_chk", sql`${t.retryCount} >= 0`),
  ],
);

export const creativePlanRequests = pgTable(
  "creative_plan_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestFingerprint: text("request_fingerprint").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id"),
    status: text("status").notNull().default("running"),
    revisionNumber: integer("revision_number").notNull().default(1),
    isExplicitRegeneration: boolean("is_explicit_regeneration").notNull().default(false),
    planJson: jsonb("plan_json"),
    validationJson: jsonb("validation_json"),
    telemetryJson: jsonb("telemetry_json"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '12 minutes'`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    unique("creative_plan_requests_owner_idem_uidx").on(t.ownerId, t.idempotencyKey),
    index("creative_plan_requests_owner_fp_idx").on(t.ownerId, t.requestFingerprint, t.updatedAt),
    index("creative_plan_requests_project_owner_idx").on(t.projectId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "creative_plan_requests_project_owner_fk",
    }),
    check("creative_plan_status_chk", sql`${t.status} IN ('running', 'completed', 'failed')`),
    check("creative_plan_rev_chk", sql`${t.revisionNumber} >= 1`),
  ],
);

export const egyptianVoiceCatalog = pgTable(
  "egyptian_voice_catalog",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    voiceId: text("voice_id").notNull().unique(),
    provider: text("provider").notNull().default("elevenlabs"),
    displayNameAr: text("display_name_ar").notNull(),
    displayNameEn: text("display_name_en").notNull(),
    dialect: text("dialect").notNull().default("egyptian_cairo"),
    gender: text("gender").notNull().default("neutral"),
    styleTagsJson: jsonb("style_tags_json").notNull().default([]),
    previewR2Key: text("preview_r2_key"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("egyptian_voice_catalog_active_idx").on(t.isActive, t.sortOrder),
    check("egyptian_voice_provider_chk", sql`${t.provider} IN ('elevenlabs', 'muejam')`),
    check("egyptian_voice_gender_chk", sql`${t.gender} IN ('male', 'female', 'neutral')`),
  ],
);

export const transcriptJobs = pgTable(
  "transcript_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id"),
    assetId: uuid("asset_id"),
    provider: text("provider").notNull(),
    providerJobId: text("provider_job_id"),
    status: text("status").notNull().default("queued"),
    language: text("language"),
    resultJson: jsonb("result_json"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("transcript_jobs_owner_idx").on(t.ownerId, t.createdAt),
    index("transcript_jobs_project_owner_idx").on(t.projectId, t.ownerId),
    index("transcript_jobs_asset_owner_idx").on(t.assetId, t.ownerId),
    foreignKey({
      columns: [t.projectId, t.ownerId],
      foreignColumns: [projects.id, projects.ownerId],
      name: "transcript_jobs_project_owner_fk",
    }),
    foreignKey({
      columns: [t.assetId, t.ownerId],
      foreignColumns: [projectAssets.id, projectAssets.ownerId],
      name: "transcript_jobs_asset_owner_fk",
    }),
    check(
      "transcript_jobs_provider_chk",
      sql`${t.provider} IN ('local_parakeet', 'assemblyai', 'runpod', 'kimi')`,
    ),
    check(
      "transcript_jobs_status_chk",
      sql`${t.status} IN ('queued', 'processing', 'completed', 'failed', 'cancelled')`,
    ),
  ],
);
