import { SITE } from "./data/site";
import DesignSystemPage from "./pages/design-system";
import EarlyAccess from "./pages/early-access";
import ForAgencies from "./pages/for-agencies";
import HomePage from "./pages/home";
import MethodNotAllowedPage from "./pages/method-not-allowed";
import NotFoundPage from "./pages/not-found";
import Pricing from "./pages/pricing";
import Privacy from "./pages/privacy";
import Recipes from "./pages/recipes";
import Terms from "./pages/terms";
import { authRoutes } from "./routes-auth";
import {
  accessJsonLd,
  agencyJsonLd,
  homeJsonLd,
  pricingJsonLd,
  recipeJsonLd,
} from "./routes-jsonld";
import type { SiteRouteMeta } from "./routes-types";

export const SITE_ROUTES: readonly SiteRouteMeta[] = [
  {
    path: "/",
    file: "index.html",
    title: SITE.title,
    description: SITE.description,
    ogImage: "/og/home.png",
    jsonLd: homeJsonLd,
    Component: HomePage,
  },
  {
    path: "/recipes",
    file: "recipes.html",
    title: "Editing Recipes - save your look, apply it in one click | Muejam Studio",
    description:
      "Recipes bundle pacing, caption style, accent and safe-zone rules so every upload feels like yours. Try three launch recipes in the live CutRoom demo.",
    ogImage: "/og/recipes.png",
    jsonLd: [recipeJsonLd],
    Component: Recipes,
  },
  {
    path: "/pricing",
    file: "pricing.html",
    title: "Pricing - a $99 Founding Pass, then one honest plan | Muejam Studio",
    description:
      "The Founding Creator Pass is $99 for a full year of Creator, normally $180. See the three planned launch plans, AI credit rates and the $299 Agency Pilot.",
    ogImage: "/og/pricing.png",
    jsonLd: [pricingJsonLd],
    Component: Pricing,
  },
  {
    path: "/for-agencies",
    file: "for-agencies.html",
    title: "For agencies - a founder-led pilot for client video | Muejam Studio",
    description:
      "A $299 founder-led Agency Pilot for one real client project: a custom Recipe, Brand Kit, 1,800 AI credits and 1 TB sync. NDA-friendly local editing.",
    ogImage: "/og/agencies.png",
    jsonLd: [agencyJsonLd],
    Component: ForAgencies,
  },
  {
    path: "/early-access",
    file: "early-access.html",
    title: "Early access - save your spot | Muejam Studio",
    description:
      "Join the Muejam Studio early-access list. No card needed today. Founding Creator Pass and Agency Pilot requests are open in small batches.",
    ogImage: "/og/early-access.png",
    jsonLd: [accessJsonLd],
    Component: EarlyAccess,
  },
  {
    path: "/privacy",
    file: "privacy.html",
    title: "Privacy - what this pre-launch site collects | Muejam Studio",
    description:
      "A plain-English privacy note for the Muejam Studio pre-launch website: what the early-access form collects, where it is stored and how to ask us to delete it.",
    ogImage: "/og/home.png",
    Component: Privacy,
  },
  {
    path: "/terms",
    file: "terms.html",
    title: "Terms - the pre-launch website | Muejam Studio",
    description:
      "The terms for using the Muejam Studio pre-launch website, joining the early-access list and requesting a Founding Creator Pass or Agency Pilot.",
    ogImage: "/og/home.png",
    Component: Terms,
  },
  {
    path: "/design-system",
    file: "design-system.html",
    title: "Design system - Muejam Studio",
    description:
      "The internal design system for Muejam Studio: color, type, components, focus and motion.",
    ogImage: "/og/home.png",
    noindex: true,
    Component: DesignSystemPage,
  },
  {
    path: "/404",
    file: "404.html",
    title: "Page not found - Muejam Studio",
    description:
      "This cut does not exist. Head back to the studio, try the CutRoom demo or browse the launch recipes.",
    ogImage: "/og/home.png",
    noindex: true,
    Component: NotFoundPage,
  },
  {
    path: "/405",
    file: "405.html",
    title: "Method not allowed - Muejam Studio",
    description:
      "This address only answers simple page visits. Head back to the studio or join the early-access list for Muejam Studio.",
    ogImage: "/og/home.png",
    noindex: true,
    Component: MethodNotAllowedPage,
  },
  ...authRoutes,
];
