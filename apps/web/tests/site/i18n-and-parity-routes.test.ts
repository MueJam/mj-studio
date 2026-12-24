import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminPaymentsPage } from "../../src/features/app/admin-payments-page";
import { CheckoutPage } from "../../src/features/app/checkout-page";
import {
  getLocaleDirection,
  type Locale,
  LocaleProvider,
  localizeHref,
  parseLocalePath,
  SUPPORTED_LOCALES,
} from "../../src/features/i18n";
import { AboutPage } from "../../src/features/site/pages/about-page";
import { ComparePage } from "../../src/features/site/pages/compare-page";
import { ContactPage } from "../../src/features/site/pages/contact-page";
import {
  CreatorProfilePage,
  CreatorsDirectoryPage,
} from "../../src/features/site/pages/creators-pages";
import { DocsPage } from "../../src/features/site/pages/docs-page";
import { LegalPage } from "../../src/features/site/pages/legal-page";
import {
  TextToSpeechProductPage,
  VoiceCloningProductPage,
} from "../../src/features/site/pages/product-pages";
import {
  ContentCreatorsSolutionPage,
  MarketersSolutionPage,
} from "../../src/features/site/pages/solution-pages";

const OWNED_FILES = [
  "src/features/i18n/locale.ts",
  "src/features/i18n/messages-types.ts",
  "src/features/i18n/messages.ts",
  "src/features/i18n/locale-provider.tsx",
  "src/features/i18n/index.ts",
  "src/features/site/pages/about-page.tsx",
  "src/features/site/pages/compare-page.tsx",
  "src/features/site/pages/contact-page.tsx",
  "src/features/site/pages/docs-page.tsx",
  "src/features/site/pages/legal-page.tsx",
  "src/features/site/pages/product-pages.tsx",
  "src/features/site/pages/solution-pages.tsx",
  "src/features/site/pages/creators-pages.tsx",
  "src/features/app/checkout-page.tsx",
  "src/features/app/admin-payments-page.tsx",
] as const;

const PARITY_ROUTES = [
  "/login",
  "/register",
  "/checkout",
  "/payment-success",
  "/subscription",
  "/about",
  "/compare",
  "/contact",
  "/docs",
  "/legal",
  "/creators",
  "/creators/nadia-mansour",
] as const;

function renderPage(locale: Locale, element: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(LocaleProvider, { locale, wrapDir: false, children: element }),
  );
}

describe("i18n locale routing & direction", () => {
  it("supports ar (RTL) and en (LTR)", () => {
    expect(SUPPORTED_LOCALES).toEqual(["ar", "en"]);
    expect(getLocaleDirection("ar")).toBe("rtl");
    expect(getLocaleDirection("en")).toBe("ltr");
  });

  it("round-trips /ar, /en and unprefixed parity route aliases", () => {
    for (const route of PARITY_ROUTES) {
      const unprefixed = parseLocalePath(route);
      expect(unprefixed.hasPrefix).toBe(false);
      expect(unprefixed.pathname).toBe(route);
      expect(unprefixed.routeKey).toBe(route);

      for (const locale of SUPPORTED_LOCALES) {
        const localized = localizeHref(locale, route);
        expect(localized).toBe(`/${locale}${route}`);
        const parsed = parseLocalePath(localized);
        expect(parsed.locale).toBe(locale);
        expect(parsed.hasPrefix).toBe(true);
        expect(parsed.pathname).toBe(route);
        expect(parsed.routeKey).toBe(route);
      }
    }
  });

  it("handles locale roots, trailing slashes, query strings and external links", () => {
    expect(parseLocalePath("/ar")).toEqual({
      locale: "ar",
      hasPrefix: true,
      pathname: "/",
      routeKey: "/",
    });
    expect(parseLocalePath("/en/")).toEqual({
      locale: "en",
      hasPrefix: true,
      pathname: "/",
      routeKey: "/",
    });
    expect(localizeHref("ar", "/")).toBe("/ar");
    expect(localizeHref("ar", "/pricing?plan=pro#top")).toBe("/ar/pricing?plan=pro#top");
    expect(localizeHref("en", "https://muejam.com/docs")).toBe("https://muejam.com/docs");
  });
});

describe("Studio marketing, docs, creators, checkout & admin pages", () => {
  const pageCases: ReadonlyArray<
    readonly [string, (locale: Locale) => ReturnType<typeof createElement>]
  > = [
    ["AboutPage", (locale) => createElement(AboutPage, { locale })],
    ["ComparePage", (locale) => createElement(ComparePage, { locale })],
    ["ContactPage", (locale) => createElement(ContactPage, { locale })],
    ["DocsPage", (locale) => createElement(DocsPage, { locale })],
    ["LegalPage", (locale) => createElement(LegalPage, { locale })],
    ["TextToSpeechProductPage", (locale) => createElement(TextToSpeechProductPage, { locale })],
    ["VoiceCloningProductPage", (locale) => createElement(VoiceCloningProductPage, { locale })],
    [
      "ContentCreatorsSolutionPage",
      (locale) => createElement(ContentCreatorsSolutionPage, { locale }),
    ],
    ["MarketersSolutionPage", (locale) => createElement(MarketersSolutionPage, { locale })],
    ["CreatorsDirectoryPage", (locale) => createElement(CreatorsDirectoryPage, { locale })],
    [
      "CreatorProfilePage",
      (locale) => createElement(CreatorProfilePage, { locale, slug: "nadia-mansour" }),
    ],
    [
      "CheckoutPage (checkout)",
      (locale) => createElement(CheckoutPage, { locale, mode: "checkout" }),
    ],
    [
      "CheckoutPage (payment-success)",
      (locale) => createElement(CheckoutPage, { locale, mode: "payment-success" }),
    ],
    [
      "CheckoutPage (subscription)",
      (locale) => createElement(CheckoutPage, { locale, mode: "subscription" }),
    ],
    [
      "AdminPaymentsPage",
      (locale) =>
        createElement(AdminPaymentsPage, {
          locale,
          initialSessions: [
            {
              sessionId: "sess-001",
              userEmail: "creator@example.com",
              provider: "manual_receipt",
              amountEgp: 450,
              status: "manual_review",
              createdAt: "2026-12-24T12:00:00Z",
            },
          ],
        }),
    ],
  ];

  for (const [name, factory] of pageCases) {
    it(`renders ${name} in both ar (RTL) and en (LTR)`, () => {
      for (const locale of SUPPORTED_LOCALES) {
        const html = renderPage(locale, factory(locale));
        expect(html.length).toBeGreaterThan(100);
        expect(html).toContain(`dir="${getLocaleDirection(locale)}"`);
        expect(html).toContain(`lang="${locale}"`);
        expect(html).toContain("<h1");
      }
    });
  }
});

describe("T-052 static safety guards", () => {
  const webRoot = resolve(import.meta.dirname, "../..");

  it("contains zero @muejam/db imports, zero dangerouslySetInnerHTML, and stays <= 400 LOC", () => {
    for (const relPath of OWNED_FILES) {
      const content = readFileSync(resolve(webRoot, relPath), "utf8");
      const lines = content.split(/\r?\n/).length;
      expect(content, relPath).not.toContain("@muejam/db");
      expect(content, relPath).not.toContain("dangerouslySetInnerHTML");
      expect(lines, `${relPath} LOC`).toBeLessThanOrEqual(400);
    }
  });
});
