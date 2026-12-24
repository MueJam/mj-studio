export type Billing = "monthly" | "annual";

export interface Plan {
  readonly id: "free" | "creator" | "pro" | "studio";
  readonly name: string;
  readonly tagline: string;
  readonly monthlyEgp: number;
  readonly annualEgp: number;
  readonly featured: boolean;
  readonly ctaHref: string;
  readonly features: readonly string[];
}

const SIGN_UP = "/sign-up";

export const PLANS: readonly Plan[] = [
  {
    id: "free",
    name: "Free",
    tagline: "For your first uploads and a clean start.",
    monthlyEgp: 0,
    annualEgp: 0,
    featured: false,
    ctaHref: SIGN_UP,
    features: [
      "Full editing timeline in the browser",
      "Transcript rough-cut tools",
      "One-click Recipes and Brand Kits",
      "16:9, 9:16, 1:1 and 4:5 framing",
      "Project files stay on your computer",
    ],
  },
  {
    id: "creator",
    name: "Creator",
    tagline: "For people who publish every week.",
    monthlyEgp: 499,
    annualEgp: 4_990,
    featured: true,
    ctaHref: SIGN_UP,
    features: [
      "Everything in Free",
      "250 AI credits every month",
      "Private cloud project sync",
      "Saved Recipes and Brand Kits",
      "Priority email support",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For bigger libraries and heavier weeks.",
    monthlyEgp: 999,
    annualEgp: 9_990,
    featured: false,
    ctaHref: SIGN_UP,
    features: [
      "Everything in Creator",
      "750 AI credits every month",
      "Larger private sync allowance",
      "Unlimited Brand Kits",
      "First access to new tools",
    ],
  },
  {
    id: "studio",
    name: "Studio",
    tagline: "For teams working on client videos together.",
    monthlyEgp: 1_999,
    annualEgp: 19_990,
    featured: false,
    ctaHref: SIGN_UP,
    features: [
      "Everything in Pro",
      "1,800 AI credits every month",
      "Shared Brand Kits and Recipes",
      "Workspace billing",
      "Priority support",
    ],
  },
];

export const PLAN_BY_ID: Record<Plan["id"], Plan> = Object.fromEntries(
  PLANS.map((plan) => [plan.id, plan]),
) as Record<Plan["id"], Plan>;

export function formatEgp(amount: number): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getPlanPrice(
  plan: Plan,
  billing: Billing,
): {
  display: string;
  cadence: string;
  billedNote: string;
  savingsNote: string;
} {
  if (plan.monthlyEgp === 0) {
    return {
      display: formatEgp(0),
      cadence: "forever",
      billedNote: "Create an account and start editing.",
      savingsNote: "",
    };
  }
  const annualMonthlyEgp = Math.round(plan.annualEgp / 12);
  const annualSavings = plan.monthlyEgp * 12 - plan.annualEgp;
  if (billing === "annual") {
    return {
      display: formatEgp(annualMonthlyEgp),
      cadence: "/ month",
      billedNote: `${formatEgp(plan.annualEgp)} billed yearly`,
      savingsNote: `Save ${formatEgp(annualSavings)} a year`,
    };
  }
  return {
    display: formatEgp(plan.monthlyEgp),
    cadence: "/ month",
    billedNote: "Billed monthly in EGP",
    savingsNote: `Or ${formatEgp(annualMonthlyEgp)} / mo billed yearly`,
  };
}
