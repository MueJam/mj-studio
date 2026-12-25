import type { PricingCopy, RecipesCopy } from "../../lib/i18n/types";

export const EN_PRICING: PricingCopy = {
  heading: "Transparent EGP pricing",
  lead: "Start editing locally for free in desktop Chrome or Edge. Below is the current server EGP catalogue while paid checkout remains in Beta review.",
  monthlyLabel: "Monthly",
  annualLabel: "Annual",
  perMonthLabel: "per month",
  perYearLabel: "per year",
  annualSavingsTemplate: "Save {amount} per year",
  creditsTemplate: "{credits} credits / month in server catalogue",
  gateNoticeTitle: "Paid checkout is gated (Beta)",
  gateNoticeBody:
    "Online purchases via Paymob remain paused until billing verification completes. Local Studio editing and account creation work free today.",
  topUpHeading: "Server top-up SKU (gated)",
  topUp: {
    name: "200 Credits Top-Up",
    description: "One-time pack defined in the live EGP server catalogue.",
    eligibilityNote: "Available only on active paid subscriptions once checkout opens.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      tagline: "Local-first timeline editing and portable project files.",
      features: [
        "Full local timeline editor in desktop Chrome or Edge",
        "Manual transcript JSON rough-cut tools",
        "Three starter Editing Recipes offline",
        "Visual timeline diff review for local proposals",
        "16:9, 9:16, 1:1, and 4:5 stage aspect preview",
        "Local WAV audio export for imported clips",
        "Portable .muejam.json project backup and import",
      ],
      ctaLabel: "Open Studio free",
    },
    {
      id: "creator",
      name: "Creator",
      tagline: "Listed monthly and annual tier in the server EGP catalogue.",
      badge: "Beta",
      features: [
        "Everything included in Free",
        "Account Recipes library and Brand Kits storage",
        "Server catalogue allocation: 250 credits per month",
      ],
      ctaLabel: "Checkout paused (Beta)",
    },
    {
      id: "pro",
      name: "Pro",
      tagline: "Higher catalogue allowance for heavier publishing schedules.",
      badge: "Beta",
      features: [
        "Everything included in Free",
        "Account Recipes library and Brand Kits storage",
        "Server catalogue allocation: 750 credits per month",
      ],
      ctaLabel: "Checkout paused (Beta)",
    },
    {
      id: "studio",
      name: "Studio",
      tagline: "Largest monthly credit allocation in the current EGP catalogue.",
      badge: "Beta",
      features: [
        "Everything included in Free",
        "Account Recipes library and Brand Kits storage",
        "Server catalogue allocation: 1,800 credits per month",
      ],
      ctaLabel: "Checkout paused (Beta)",
    },
  ],
  faqHeading: "Pricing questions",
  faqs: [
    {
      question: "Can I edit without paying today?",
      answer:
        "Yes. Local timeline editing, starter Recipes, manual transcript JSON rough cuts, visual diff review, and local WAV audio export run in desktop Chrome or Edge for free.",
    },
    {
      question: "Why are paid purchase buttons paused?",
      answer:
        "Paid checkout via Paymob is still marked Beta pending end-to-end sandbox verification and live credit-consuming workflows. We publish the exact server EGP catalogue openly without accepting premature charges.",
    },
    {
      question: "How are annual savings calculated?",
      answer:
        "Annual catalogue prices equal ten months of the monthly price, saving two full months per year in Egyptian pounds.",
    },
    {
      question: "What happens to my edits if I switch computers?",
      answer:
        "Download your .muejam.json backup file from Studio and import it on your destination computer inside desktop Chrome or Edge.",
    },
  ],
};

export const EN_RECIPES: RecipesCopy = {
  heading: "Editing Recipes",
  lead: "Three starter presets built right into Studio. Open any Recipe to inspect its pacing notes and apply it to your local project.",
  openInStudioLabel: "Open in Studio",
  bestForLabel: "Best for",
  paceLabel: "Pace",
  captionStyleLabel: "Title & label style",
  stepsHeading: "How to apply",
  backToRecipes: "Back to Recipes",
  items: [
    {
      id: "founder-explainer",
      name: "Founder Explainer",
      summary: "Steady pacing with calm lower-third framing for product walkthroughs and talks.",
      description:
        "Built for weekly video essays and product walkthroughs. Leaves thoughtful pauses intact and keeps on-screen titles neatly anchored in the lower third.",
      bestFor: "Talks & walkthroughs",
      pace: "Steady",
      captionStyle: "Clean",
      artAlt:
        "Blue block-print illustration of a tiger curled among flowers and leaves on warm cream paper.",
      plateCaption: "Steady hands, clear story",
      steps: [
        "Open Studio in desktop Chrome or Edge and import your source footage.",
        "Open the Recipes panel and select Founder Explainer.",
        "Apply the preset, inspect the updated timeline, and save a .muejam.json backup.",
      ],
    },
    {
      id: "fast-shorts",
      name: "Fast Shorts",
      summary: "Tight vertical pacing built for 9:16 cuts and concise hooks.",
      description:
        "Designed for short-form storytelling where every second counts. Tightens dead air from your imported transcript JSON and keeps framing centered for vertical screens.",
      bestFor: "Short vertical clips",
      pace: "Tight",
      captionStyle: "Bold",
      artAlt:
        "Woodcut-style illustration of a dancer in flowing green and cream robes against mustard, brick red, and teal panels.",
      plateCaption: "Make every second count",
      steps: [
        "Switch stage framing to 9:16 inside Studio.",
        "Select Fast Shorts from the starter Recipes list.",
        "Review the timeline changes and undo or adjust any cut cleanly.",
      ],
    },
    {
      id: "editorial",
      name: "Editorial",
      summary: "Relaxed breathing room with considered title-card styling for brand stories.",
      description:
        "Ideal for documentaries and considered essays. Gives shots room to breathe with calm visual balance and understated editorial title styling.",
      bestFor: "Essays & brand stories",
      pace: "Relaxed",
      captionStyle: "Editorial",
      artAlt:
        "Engraved cream-on-oxblood illustration of a hand pouring tea beside a lantern beneath an ornate arch.",
      plateCaption: "Let the story breathe",
      steps: [
        "Arrange your key shots inside the Studio timeline.",
        "Choose Editorial from the starter Recipes panel.",
        "Preview framing across 16:9 or 4:5 and export a .muejam.json backup when ready.",
      ],
    },
  ],
};
