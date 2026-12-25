import type {
  CommonCopy,
  GlossaryTerms,
  ManifestCopy,
  NavCopy,
  SystemCopy,
} from "../../lib/i18n/types";

export const EN_GLOSSARY: GlossaryTerms = {
  editVerb: "Edit",
  editNoun: "Editing",
  speakVerb: "Speak",
  speakNoun: "Voice",
  enhanceVerb: "Enhance",
  enhanceNoun: "Enhancement",
  publishVerb: "Publish",
  publishNoun: "Publishing",
  localFirst: "Local-first",
};

export const EN_COMMON: CommonCopy = {
  brand: "Muejam Studio",
  skipToContent: "Skip to content",
  switchLocaleLabel: "Switch language to Arabic",
  switchLocaleShort: "العربية",
  liveBadge: "Live",
  betaBadge: "Beta",
  loading: "Loading…",
  retry: "Retry",
  backHome: "Back to home",
  openStudio: "Open Studio",
  browserScopeNote:
    "The local Studio editor runs in a current desktop version of Chrome or Edge with WebGPU, WebCodecs, and SharedArrayBuffer enabled.",
  copyrightTemplate: "© {year} Muejam Studio. Local-first browser editing built in Cairo.",
};

export const EN_NAV: NavCopy = {
  primaryLabel: "Primary navigation",
  footerLabel: "Footer navigation",
  home: "Home",
  edit: "Edit",
  agencies: "For Agencies",
  recipes: "Recipes",
  pricing: "Pricing",
  docs: "Docs",
  about: "About",
  signIn: "Sign in",
  createAccount: "Create account",
  footerGroups: [
    {
      title: "Product",
      links: [
        { label: "Edit", href: "/edit" },
        { label: "Recipes", href: "/recipes" },
        { label: "For Agencies", href: "/for-agencies" },
        { label: "Pricing", href: "/pricing" },
        { label: "Open Studio", href: "/studio" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Documentation", href: "/docs" },
        { label: "About", href: "/about" },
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
  ],
};

export const EN_MANIFEST: ManifestCopy = {
  name: "Muejam Studio",
  shortName: "Muejam",
  description:
    "A local-first browser video studio built in Cairo for cutting timelines, manual transcript rough cuts, and repeatable Editing Recipes.",
};

export const EN_SYSTEM: SystemCopy = {
  notFoundTitle: "Page not found",
  notFoundBody: "We could not find the page you requested. Return home or open the Studio editor.",
  methodNotAllowedTitle: "Method not allowed",
  methodNotAllowedBody: "This page accepts GET and HEAD requests.",
  errorTitle: "Something went wrong",
  errorBody: "We hit an unexpected error while loading this page. Please try again.",
  globalErrorTitle: "Application error",
  globalErrorBody: "The page could not finish rendering. Reload to start fresh.",
  offlineTitle: "You appear to be offline",
  offlineBody: "Check your connection and retry to continue loading account features.",
  forbiddenTitle: "Permission denied",
  forbiddenBody: "You do not have permission to view this resource.",
};
