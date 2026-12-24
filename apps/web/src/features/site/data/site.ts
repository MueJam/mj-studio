export const SITE = {
  name: "Muejam Studio",
  url: "https://muejam.com",
  title: "Muejam Studio - Cut the dead air. Ship it weekly.",
  description:
    "Muejam is a browser video studio for solo creators who publish weekly: cut the dead air, add clean captions, and keep your footage on your own computer.",
  ogImage: "/og/home.png",
  locale: "en",
  contactEmail: "",
  social: [],
} as const;

export const NAV_LINKS = [
  { label: "Features", href: "/#why" },
  { label: "Recipes", href: "/recipes" },
  { label: "Pricing", href: "/pricing" },
] as const;

export const FOOTER_LINKS = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "/#why" },
      { label: "Recipes", href: "/recipes" },
      { label: "Pricing", href: "/pricing" },
      { label: "Open Studio", href: "/studio" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Sign in", href: "/sign-in" },
      { label: "Create account", href: "/sign-up" },
      { label: "Forgot password", href: "/forgot-password" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
] as const;
