import { z } from "zod";

export const PUBLIC_RECIPE_OPERATIONS = new Set([
  "ListPublishedRecipes",
  "GetPublishedRecipeBySlug",
]);

export const AUTHENTICATED_GRAPHQL_OPERATIONS = new Set([
  ...PUBLIC_RECIPE_OPERATIONS,
  "ListMyRecipes",
  "ListMyProjects",
  "GetProjectById",
  "GetBillingSummary",
  "GetCreditLedger",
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
