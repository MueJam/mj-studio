export const SITE = {
  name: "Muejam Studio",
  url: "https://muejam.com",
  title: "Muejam Studio — Cut the dead air. Ship it weekly.",
  description:
    "Muejam is a browser video studio for solo creators who publish weekly: cut the dead air, add clean captions, and keep your footage on your own computer.",
  ogImage: "/og/home.png",
  locale: "en",
  /* Pre-launch: no public contact email or social profiles are invented here. */
  contactEmail: "",
  social: [],
} as const;

export const NAV_LINKS = [
  { label: "How it works", href: "/#demo" },
  { label: "Recipes", href: "/recipes" },
  { label: "Pricing", href: "/pricing" },
  { label: "For agencies", href: "/for-agencies" },
] as const;

export const FOOTER_LINKS = [
  {
    title: "Explore",
    links: [
      { label: "How it works", href: "/#demo" },
      { label: "Recipes", href: "/recipes" },
      { label: "Pricing", href: "/pricing" },
      { label: "For agencies", href: "/for-agencies" },
    ],
  },
  {
    title: "Early access",
    links: [
      { label: "Join the list", href: "/early-access" },
      { label: "Founding Creator Pass", href: "/early-access?plan=founder" },
      { label: "Agency Pilot", href: "/early-access?plan=agency" },
    ],
  },
  {
    title: "Studio",
    links: [
      { label: "Design system", href: "/design-system" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
  {
    title: "Preview",
    links: [
      { label: "Studio preview", href: "/studio" },
      { label: "Sign in preview", href: "/sign-in" },
      { label: "Sign up preview", href: "/sign-up" },
      { label: "Forgot password", href: "/forgot-password" },
    ],
  },
] as const;

export const WAITLIST_PLANS = ["free", "creator", "pro", "founder", "agency", "updates"] as const;
export type WaitlistPlan = (typeof WAITLIST_PLANS)[number];
