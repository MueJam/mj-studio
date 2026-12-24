import { z } from "zod";

export const PUBLIC_RECIPE_OPERATIONS = new Set([
  "ListPublishedRecipes",
  "GetPublishedRecipeBySlug",
  "ListPublishedTemplates",
  "ListEgyptianVoices",
]);

export const AUTHENTICATED_GRAPHQL_OPERATIONS = new Set([
  ...PUBLIC_RECIPE_OPERATIONS,
  "ListMyRecipes",
  "ListMyProjects",
  "GetProjectById",
  "GetBillingSummary",
  "GetCreditLedger",
  "ListMyTemplates",
  "ListMyFolders",
  "ListMyToolGenerations",
  "ListMyYoutubeChannels",
  "ListMyYoutubeJobs",
]);

export const LIST_PUBLISHED_RECIPES_QUERY = `
query ListPublishedRecipes($limit: Int = 24) {
  recipes(where: { is_public: { _eq: true } }, order_by: { created_at: desc }, limit: $limit) {
    slug
    name
    description
    preset_json
    created_at
    updated_at
  }
}`;

export const GET_PUBLISHED_RECIPE_QUERY = `
query GetPublishedRecipeBySlug($slug: String!) {
  recipes(where: { slug: { _eq: $slug }, is_public: { _eq: true } }, limit: 1) {
    slug
    name
    description
    preset_json
    created_at
    updated_at
  }
}`;

export const LIST_MY_RECIPES_QUERY = `
query ListMyRecipes($limit: Int = 50) {
  recipes(order_by: { updated_at: desc }, limit: $limit) {
    slug
    name
    description
    preset_json
    is_public
    created_at
    updated_at
  }
}`;

export const LIST_MY_PROJECTS_QUERY = `
query ListMyProjects($limit: Int = 50) {
  projects(order_by: { updated_at: desc }, limit: $limit) {
    id
    title
    width
    height
    fps_num
    fps_den
    color_space
    timeline_rev
    updated_at
  }
}`;

export const GET_PROJECT_BY_ID_QUERY = `
query GetProjectById($id: uuid!) {
  projects(where: { id: { _eq: $id } }, limit: 1) {
    id
    title
    width
    height
    fps_num
    fps_den
    color_space
    audio_sample_rate
    timeline_rev
    created_at
    updated_at
  }
}`;

export const GET_BILLING_SUMMARY_QUERY = `
query GetBillingSummary {
  user_wallets(limit: 1) {
    available
    reserved
    updated_at
  }
  subscriptions(where: { status: { _in: ["trialing", "active", "past_due", "paused"] } }, limit: 1) {
    id
    plan_tier
    billing_period
    status
    amount_cents
    currency
    monthly_credit_grant
    current_period_end
  }
  credit_ledger(order_by: { created_at: desc }, limit: 25) {
    id
    status
    delta_credits
    provider
    created_at
  }
}`;

export const GET_CREDIT_LEDGER_QUERY = `
query GetCreditLedger($limit: Int = 50) {
  credit_ledger(order_by: { created_at: desc }, limit: $limit) {
    id
    status
    delta_credits
    provider
    amount_cents
    currency
    billing_period
    created_at
  }
}`;

export const recipeRowSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string().default(""),
  preset_json: z.unknown(),
  is_public: z.boolean().optional(),
  created_at: z.string(),
  updated_at: z.string().optional(),
});

export const listPublishedRecipesSchema = z.object({
  recipes: z.array(recipeRowSchema),
});

export const projectRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps_num: z.number().int().positive(),
  fps_den: z.number().int().positive(),
  color_space: z.string(),
  audio_sample_rate: z.number().int().positive().optional(),
  timeline_rev: z.number().int().nonnegative(),
  created_at: z.string().optional(),
  updated_at: z.string(),
});

export const listMyProjectsSchema = z.object({
  projects: z.array(projectRowSchema),
});

export const subscriptionRowSchema = z.object({
  id: z.string(),
  plan_tier: z.string(),
  billing_period: z.string(),
  status: z.string(),
  amount_cents: z.number().int().nonnegative(),
  currency: z.string(),
  monthly_credit_grant: z.number().int().nonnegative(),
  current_period_end: z.string(),
});

export const creditLedgerRowSchema = z.object({
  id: z.string(),
  status: z.string(),
  delta_credits: z.number().int(),
  provider: z.string().nullable().optional(),
  amount_cents: z.number().int().nullable().optional(),
  currency: z.string().nullable().optional(),
  billing_period: z.string().nullable().optional(),
  created_at: z.string(),
});

export const billingSummarySchema = z.object({
  user_wallets: z.array(
    z.object({
      available: z.number().int().nonnegative(),
      reserved: z.number().int().nonnegative(),
      updated_at: z.string(),
    }),
  ),
  subscriptions: z.array(subscriptionRowSchema).default([]),
  credit_ledger: z.array(creditLedgerRowSchema),
});

export const creditLedgerListSchema = z.object({
  credit_ledger: z.array(creditLedgerRowSchema),
});

export const LIST_PUBLISHED_TEMPLATES_QUERY = `
query ListPublishedTemplates($limit: Int = 24) {
  templates(where: { is_public: { _eq: true } }, order_by: { use_count: desc }, limit: $limit) {
    id
    name
    description
    category
    thumbnail_r2_key
    use_count
    created_at
    updated_at
  }
}`;

export const LIST_MY_TEMPLATES_QUERY = `
query ListMyTemplates($limit: Int = 50) {
  templates(order_by: { updated_at: desc }, limit: $limit) {
    id
    name
    description
    category
    is_public
    thumbnail_r2_key
    use_count
    updated_at
  }
}`;

export const LIST_MY_FOLDERS_QUERY = `
query ListMyFolders($limit: Int = 50) {
  project_folders(order_by: { updated_at: desc }, limit: $limit) {
    id
    name
    color_token
    created_at
    updated_at
  }
}`;

export const LIST_MY_TOOL_GENERATIONS_QUERY = `
query ListMyToolGenerations($toolId: String, $limit: Int = 50) {
  ai_tool_generations(
    where: { archived_at: { _is_null: true }, tool_id: { _eq: $toolId } }
    order_by: { created_at: desc }
    limit: $limit
  ) {
    id
    project_id
    tool_id
    title
    status
    credits_used
    is_favorite
    created_at
  }
}`;

export const LIST_EGYPTIAN_VOICES_QUERY = `
query ListEgyptianVoices($limit: Int = 50) {
  egyptian_voice_catalog(
    where: { is_active: { _eq: true } }
    order_by: { sort_order: asc }
    limit: $limit
  ) {
    id
    voice_id
    provider
    display_name_ar
    display_name_en
    dialect
    gender
    style_tags_json
    preview_r2_key
  }
}`;

export const LIST_MY_YOUTUBE_CHANNELS_QUERY = `
query ListMyYoutubeChannels {
  youtube_channels(where: { is_active: { _eq: true } }, order_by: { updated_at: desc }) {
    id
    channel_id
    channel_title
    thumbnail_url
    is_active
    updated_at
  }
}`;

export const LIST_MY_YOUTUBE_JOBS_QUERY = `
query ListMyYoutubeJobs($limit: Int = 50) {
  youtube_publish_jobs(order_by: { created_at: desc }, limit: $limit) {
    id
    project_id
    channel_id
    youtube_video_id
    title
    privacy_status
    status
    upload_progress_pct
    created_at
    completed_at
  }
}`;

export const templateSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  category: z.string(),
  is_public: z.boolean().optional(),
  thumbnail_r2_key: z.string().nullable().optional(),
  use_count: z.number().int().nonnegative(),
  created_at: z.string().optional(),
  updated_at: z.string(),
});

export const folderSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  color_token: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const egyptianVoiceRowSchema = z.object({
  id: z.string(),
  voice_id: z.string(),
  provider: z.string(),
  display_name_ar: z.string(),
  display_name_en: z.string(),
  dialect: z.string(),
  gender: z.string(),
  style_tags_json: z.unknown(),
  preview_r2_key: z.string().nullable().optional(),
});
