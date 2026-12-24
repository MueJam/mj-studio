import { SITE } from "./data/site";
import HomePage from "./pages/home";
import MethodNotAllowedPage from "./pages/method-not-allowed";
import NotFoundPage from "./pages/not-found";
import Pricing from "./pages/pricing";
import Privacy from "./pages/privacy";
import Recipes from "./pages/recipes";
import Terms from "./pages/terms";
import { authRoutes } from "./routes-auth";
import { homeJsonLd, pricingJsonLd, recipeJsonLd } from "./routes-jsonld";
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
      "Recipes bundle pacing, caption style, accent and safe-zone rules so every upload feels like yours. Save one and apply it to every video.",
    ogImage: "/og/recipes.png",
    jsonLd: [recipeJsonLd],
    Component: Recipes,
  },
  {
    path: "/pricing",
    file: "pricing.html",
    title: "Pricing - simple plans in EGP | Muejam Studio",
    description:
      "Start free, then choose Creator, Pro or Studio. Monthly and annual plans billed in Egyptian pounds through Paymob.",
    ogImage: "/og/pricing.png",
    jsonLd: [pricingJsonLd],
    Component: Pricing,
  },
  {
    path: "/privacy",
    file: "privacy.html",
    title: "Privacy - what Muejam Studio collects | Muejam Studio",
    description:
      "A plain-English privacy note for Muejam Studio: what an account stores, how projects and media are handled and how to ask us to delete your data.",
    ogImage: "/og/home.png",
    Component: Privacy,
  },
  {
    path: "/terms",
    file: "terms.html",
    title: "Terms - using Muejam Studio | Muejam Studio",
    description:
      "The terms for using the Muejam Studio website, accounts, local editor and paid plans.",
    ogImage: "/og/home.png",
    Component: Terms,
  },
  {
    path: "/404",
    file: "404.html",
    title: "Page not found - Muejam Studio",
    description: "This cut does not exist. Head back to the studio or browse the editing recipes.",
    ogImage: "/og/home.png",
    noindex: true,
    Component: NotFoundPage,
  },
  {
    path: "/405",
    file: "405.html",
    title: "Method not allowed - Muejam Studio",
    description:
      "This address only answers simple page visits. Head back to the studio or sign in to your account.",
    ogImage: "/og/home.png",
    noindex: true,
    Component: MethodNotAllowedPage,
  },
  ...authRoutes,
];
