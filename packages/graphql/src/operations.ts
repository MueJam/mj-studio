import { z } from "zod";

export const PUBLIC_RECIPE_OPERATIONS = new Set([
  "ListPublishedRecipes",
  "GetPublishedRecipeBySlug",
]);

export const LIST_PUBLISHED_RECIPES_QUERY = `
query ListPublishedRecipes($limit: Int = 24) {
  recipes(where: { is_public: { _eq: true } }, order_by: { created_at: desc }, limit: $limit) {
    id
    slug
    title
    description
    preset_json
    created_at
  }
}`;

export const GET_PUBLISHED_RECIPE_QUERY = `
query GetPublishedRecipeBySlug($slug: String!) {
  recipes(where: { slug: { _eq: $slug }, is_public: { _eq: true } }, limit: 1) {
    id
    slug
    title
    description
    preset_json
    created_at
  }
}`;

export const LIST_MY_PROJECTS_QUERY = `
query ListMyProjects($limit: Int = 50) {
  projects(order_by: { updated_at: desc }, limit: $limit) {
    id
    title
    aspect_ratio
    fps_num
    fps_den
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
  credit_ledger(order_by: { created_at: desc }, limit: 25) {
    id
    status
    delta_credits
    provider
    created_at
  }
}`;

export const recipeRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  preset_json: z.unknown(),
  created_at: z.string(),
});

export const listPublishedRecipesSchema = z.object({
  recipes: z.array(recipeRowSchema),
});

export const projectRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  aspect_ratio: z.string().nullable().optional(),
  fps_num: z.number().int().positive().nullable().optional(),
  fps_den: z.number().int().positive().nullable().optional(),
  updated_at: z.string(),
});

export const listMyProjectsSchema = z.object({
  projects: z.array(projectRowSchema),
});

export const billingSummarySchema = z.object({
  user_wallets: z.array(
    z.object({
      available: z.number().int().nonnegative(),
      reserved: z.number().int().nonnegative(),
      updated_at: z.string(),
    }),
  ),
  credit_ledger: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      delta_credits: z.number().int(),
      provider: z.string().nullable().optional(),
      created_at: z.string(),
    }),
  ),
});
