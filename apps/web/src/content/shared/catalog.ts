export const PLAN_IDS = ["free", "creator", "pro", "studio"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface CatalogPlanSpec {
  readonly id: PlanId;
  readonly monthlySku: string | null;
  readonly annualSku: string | null;
  readonly monthlyEgp: number;
  readonly annualEgp: number;
  readonly annualSavingsEgp: number;
  readonly monthlyCredits: number;
  readonly featured: boolean;
}

/**
 * Mirror of server-authoritative EGP catalogue in `apps/edge-api/src/routes/billing/catalog.ts`.
 * Verified by `apps/web/tests/i18n/truth-and-claims.test.ts` via `node:fs` (zero cross-app imports).
 */
export const PLAN_CATALOG: readonly CatalogPlanSpec[] = [
  {
    id: "free",
    monthlySku: null,
    annualSku: null,
    monthlyEgp: 0,
    annualEgp: 0,
    annualSavingsEgp: 0,
    monthlyCredits: 0,
    featured: false,
  },
  {
    id: "creator",
    monthlySku: "creator_monthly",
    annualSku: "creator_annual",
    monthlyEgp: 499,
    annualEgp: 4_990,
    annualSavingsEgp: 998,
    monthlyCredits: 250,
    featured: true,
  },
  {
    id: "pro",
    monthlySku: "pro_monthly",
    annualSku: "pro_annual",
    monthlyEgp: 999,
    annualEgp: 9_990,
    annualSavingsEgp: 1_998,
    monthlyCredits: 750,
    featured: false,
  },
  {
    id: "studio",
    monthlySku: "studio_monthly",
    annualSku: "studio_annual",
    monthlyEgp: 1_999,
    annualEgp: 19_990,
    annualSavingsEgp: 3_998,
    monthlyCredits: 1_800,
    featured: false,
  },
];

export const TOPUP_CATALOG = {
  sku: "topup_200",
  priceEgp: 250,
  credits: 200,
  requiresPaidSubscription: true,
} as const;

export const STARTER_RECIPE_IDS = ["founder-explainer", "fast-shorts", "editorial"] as const;
export type StarterRecipeId = (typeof STARTER_RECIPE_IDS)[number];

export interface StarterRecipeMeta {
  readonly id: StarterRecipeId;
  readonly art: "tiger" | "dancer" | "tea";
  readonly ogImage: string;
}

export const STARTER_RECIPES_META: readonly StarterRecipeMeta[] = [
  { id: "founder-explainer", art: "tiger", ogImage: "/og/recipes.png" },
  { id: "fast-shorts", art: "dancer", ogImage: "/og/recipes.png" },
  { id: "editorial", art: "tea", ogImage: "/og/recipes.png" },
];

export const OG_ASSETS = {
  home: "/og/home.png",
  edit: "/og/home.png",
  agencies: "/og/agencies.png",
  pricing: "/og/pricing.png",
  recipes: "/og/recipes.png",
  docs: "/og/home.png",
  about: "/og/home.png",
} as const;

export function getPlanCatalogById(id: PlanId): CatalogPlanSpec {
  const found = PLAN_CATALOG.find((plan) => plan.id === id);
  if (found === undefined) throw new Error(`Unknown plan id: ${id}`);
  return found;
}
