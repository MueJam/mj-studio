export type Billing = "monthly" | "annual";

export interface Plan {
  id: "free" | "creator" | "pro";
  name: string;
  tagline: string;
  monthly: number;
  annualMonthly: number;
  annualTotal: number;
  annualSavings: number;
  featured: boolean;
  cta: string;
  planParam: "free" | "creator" | "pro";
  features: readonly string[];
  later?: string;
}

export const PLANS: readonly Plan[] = [
  {
    id: "free",
    name: "Free",
    tagline: "For your first uploads and a clean start.",
    monthly: 0,
    annualMonthly: 0,
    annualTotal: 0,
    annualSavings: 0,
    featured: false,
    cta: "Get early access",
    planParam: "free",
    features: [
      "Full editing timeline",
      "Clean 1080p exports, zero watermark",
      "30 min / month of transcript cutting",
      "5 AI Co-Director passes / month",
      "Apply public one-click Recipes",
      "Editing happens on your computer",
    ],
  },
  {
    id: "creator",
    name: "Creator",
    tagline: "For people who publish every week.",
    monthly: 19,
    annualMonthly: 15,
    annualTotal: 180,
    annualSavings: 48,
    featured: true,
    cta: "Get early access",
    planParam: "creator",
    features: [
      "Everything in Free",
      "Unlimited transcript cutting & silence removal",
      "250 AI credits / month",
      "4K local exports",
      "3 Brand Kits & saved Recipes",
      "50 GB private sync",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For bigger libraries and heavier AI weeks.",
    monthly: 39,
    annualMonthly: 29,
    annualTotal: 348,
    annualSavings: 120,
    featured: false,
    cta: "Get early access",
    planParam: "pro",
    features: [
      "Everything in Creator",
      "750 AI credits / month",
      "Priority AI Co-Director",
      "Unlimited Brand Kits",
      "250 GB private sync",
      "First access to new tools as they ship",
    ],
    later:
      "Later, included on Pro: Auto-Reframe, Highlight Clipper and 20 cloud 4K exports a month.",
  },
];

export const PLAN_BY_ID: Record<Plan["id"], Plan> = Object.fromEntries(
  PLANS.map((plan) => [plan.id, plan]),
) as Record<Plan["id"], Plan>;

export const FOUNDING_PASS = {
  name: "Founding Creator Pass",
  price: 99,
  normalPrice: 180,
  seatsPerBatch: 25,
  cta: "Request a Founding seat",
  href: "/early-access?plan=founder",
  points: [
    "A full year of Creator — normally $180",
    "A done-with-you rough cut for one of your videos",
    "25 seats per batch, opened in order",
    "No card charged today",
  ],
} as const;

export const AGENCY_PILOT = {
  name: "Agency Pilot",
  price: 299,
  cta: "Apply for an agency pilot",
  href: "/early-access?plan=agency",
  studioMonthly: 79,
  studioAnnualMonthly: 59,
  studioAnnualTotal: 708,
  seats: 3,
  extraSeatMonthly: 22,
  credits: 1800,
  sync: "1 TB",
  now: [
    "Founder-led pilot with one real client project",
    "1,800 AI credits and 1 TB private sync",
    "Custom client Recipes and Brand Kits",
    "NDA-friendly, zero-retention working agreement",
  ],
  atFullLaunch: [
    "Three-seat Studio workspace",
    "Shared workspaces and Brand Kits",
    "Timestamped client review links",
    "Extra seats for $22 / month each",
  ],
} as const;

export const CREDIT_RATES = [
  {
    action: "Local cut, silence removal, captions & local export",
    cost: "0 credits",
    note: "Runs on your computer.",
  },
  {
    action: "One AI Co-Director edit pass",
    cost: "2 credits",
    note: "You see the diff and cost before applying.",
  },
  {
    action: "One minute of AI voiceover + stock B-roll search",
    cost: "10 credits",
    note: "Optional cloud voice and stock.",
  },
  {
    action: "One 5-second generated B-roll clip",
    cost: "40 credits",
    note: "Optional generative video.",
  },
] as const;

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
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
  if (plan.monthly === 0) {
    return {
      display: formatUsd(0),
      cadence: "forever",
      billedNote: "No card needed to join the early-access list.",
      savingsNote: "",
    };
  }

  if (billing === "annual") {
    return {
      display: formatUsd(plan.annualMonthly),
      cadence: "/ month",
      billedNote: `${formatUsd(plan.annualTotal)} billed yearly`,
      savingsNote: `Save ${formatUsd(plan.annualSavings)} a year`,
    };
  }

  return {
    display: formatUsd(plan.monthly),
    cadence: "/ month",
    billedNote: "Billed monthly at launch",
    savingsNote: `Or ${formatUsd(plan.annualMonthly)} / mo billed yearly`,
  };
}

export function getPlanInterest(planParam: string | null | undefined): {
  intent: "founder" | "agency" | "updates";
  interestLabel: string;
} {
  switch (planParam) {
    case "founder":
      return { intent: "founder", interestLabel: "Founding Creator Pass" };
    case "agency":
      return { intent: "agency", interestLabel: "Agency Pilot" };
    case "creator":
      return { intent: "updates", interestLabel: "Creator plan" };
    case "pro":
      return { intent: "updates", interestLabel: "Pro plan" };
    case "free":
      return { intent: "updates", interestLabel: "Free plan" };
    default:
      return { intent: "updates", interestLabel: "" };
  }
}
