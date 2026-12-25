import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type CatalogPlanSpec, DICTIONARIES, PLAN_CATALOG, TOPUP_CATALOG } from "../../src/content";
import { collectLeafStrings } from "./test-utils";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const REPO_ROOT = resolve(WEB_ROOT, "../..");
const SERVER_CATALOG_PATH = resolve(REPO_ROOT, "apps/edge-api/src/routes/billing/catalog.ts");

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

const BANNED_CLAIM_PATTERNS: readonly RegExp[] = [
  /lorem ipsum/i,
  /\bTODO\b|\bTBD\b|\bFIXME\b/,
  /coming soon|waitlist|early access|founding pass/i,
  /Nadia Mansour|Karim Adel/i,
  /\bcloud sync\b|private cloud project sync|larger private sync allowance/i,
  /\bcross-device\b|every device you sign in from/i,
  /priority email support|first access to new tools|shared brand kits|workspace billing|unlimited brand kits/i,
  /voice cloning|automatic captions|auto-captions|generated voice|stock b-roll/i,
  /youtube upload|publish to youtube|central pay/i,
  /export mp4|export webm|mp4\/webm export/i,
  /\bany browser\b|\bany device\b|wcag aa compliant/i,
  /early-access\.png/i,
  /©\s*2026/,
  /قريباً|قائمة الانتظار/,
  /مزامنة سحابية|استنساخ الصوت|ترجمة تلقائية|تصدير فيديو/,
  /دعم عبر البريد ذو أولوية|باقة المؤسسات|نشر مباشر على يوتيوب/,
];

const GATED_NAV_HREFS = [
  "/speak",
  "/enhance",
  "/publish",
  "/creators",
  "/contact",
  "/legal",
  "/privacy",
  "/terms",
  "/demo",
  "/ai-demo",
];

interface ParsedSku {
  amountCents: number;
  currency: string;
  billingPeriod: string;
  creditGrant: number;
  requiresPaidSubscription: boolean;
}

function requireField(body: string, pattern: RegExp, sku: string, label: string): string {
  const match = pattern.exec(body);
  if (match === null || match[1] === undefined) {
    throw new Error(`Missing ${label} in billing SKU block for ${sku}`);
  }
  return match[1];
}

function parseServerCatalogSkus(source: string): Map<string, ParsedSku> {
  const result = new Map<string, ParsedSku>();
  for (const match of source.matchAll(/(\w+):\s*\{([^}]*)\}/g)) {
    const body = match[2] ?? "";
    const skuMatch = /productKey:\s*"([^"]+)"/.exec(body);
    if (skuMatch === null || skuMatch[1] === undefined) continue;
    const sku = skuMatch[1];
    result.set(sku, {
      amountCents: Number(
        requireField(body, /amountCents:\s*([\d_]+)/, sku, "amountCents").replace(/_/g, ""),
      ),
      currency: requireField(body, /currency:\s*"([^"]+)"/, sku, "currency"),
      billingPeriod: requireField(body, /billingPeriod:\s*"([^"]+)"/, sku, "billingPeriod"),
      creditGrant: Number(
        requireField(body, /creditGrant:\s*([\d_]+)/, sku, "creditGrant").replace(/_/g, ""),
      ),
      requiresPaidSubscription:
        requireField(
          body,
          /requiresPaidSubscription:\s*(true|false)/,
          sku,
          "requiresPaidSubscription",
        ) === "true",
    });
  }
  return result;
}

function assertPlanMatchesServer(plan: CatalogPlanSpec, serverSkus: Map<string, ParsedSku>): void {
  if (plan.monthlySku !== null) {
    expect(serverSkus.get(plan.monthlySku)).toEqual({
      amountCents: plan.monthlyEgp * 100,
      currency: "EGP",
      billingPeriod: "monthly",
      creditGrant: plan.monthlyCredits,
      requiresPaidSubscription: false,
    });
  }
  if (plan.annualSku !== null) {
    expect(serverSkus.get(plan.annualSku)).toEqual({
      amountCents: plan.annualEgp * 100,
      currency: "EGP",
      billingPeriod: "annual",
      creditGrant: plan.monthlyCredits,
      requiresPaidSubscription: false,
    });
    expect(plan.annualSavingsEgp).toBe(plan.monthlyEgp * 12 - plan.annualEgp);
  }
}

function assertDictionaryMatchesCatalog(): void {
  expect(DICTIONARIES.en.pricing.plans.map((p) => p.id)).toEqual(PLAN_CATALOG.map((p) => p.id));
  expect(DICTIONARIES.ar.pricing.plans.map((p) => p.id)).toEqual(PLAN_CATALOG.map((p) => p.id));
  expect(DICTIONARIES.en.recipes.items.map((r) => r.id)).toEqual(
    DICTIONARIES.ar.recipes.items.map((r) => r.id),
  );
  for (const plan of PLAN_CATALOG) {
    if (plan.monthlyCredits <= 0) continue;
    const needle = new Intl.NumberFormat("en-EG").format(plan.monthlyCredits);
    const enText =
      DICTIONARIES.en.pricing.plans.find((p) => p.id === plan.id)?.features.join(" ") ?? "";
    const arText =
      DICTIONARIES.ar.pricing.plans.find((p) => p.id === plan.id)?.features.join(" ") ?? "";
    expect(enText).toContain(needle);
    expect(arText).toContain(needle);
  }
}

describe("T-060 truth-matrix claim guards, server EGP catalog parity & hygiene", () => {
  it("contains zero placeholder copy, banned claims, or invented trust signals across EN and AR", () => {
    for (const locale of ["en", "ar"] as const) {
      const leaves = collectLeafStrings(DICTIONARIES[locale]);
      for (const [path, value] of leaves) {
        for (const pattern of BANNED_CLAIM_PATTERNS) {
          expect(value, `${locale}:${path} matched banned pattern ${pattern}`).not.toMatch(pattern);
        }
      }
    }
  });

  it("links footer navigation exclusively to open canonical or auth/studio routes", () => {
    for (const locale of ["en", "ar"] as const) {
      const hrefs = DICTIONARIES[locale].nav.footerGroups.flatMap((g) =>
        g.links.map((l) => l.href),
      );
      for (const href of hrefs) {
        expect(GATED_NAV_HREFS).not.toContain(href);
      }
    }
  });

  it("matches apps/edge-api billing catalog SKUs, prices, credits, and eligibility one-to-one", () => {
    const serverSource = readFileSync(SERVER_CATALOG_PATH, "utf8");
    const serverSkus = parseServerCatalogSkus(serverSource);
    const localSkus = new Set<string>([TOPUP_CATALOG.sku]);
    for (const plan of PLAN_CATALOG) {
      if (plan.monthlySku !== null) localSkus.add(plan.monthlySku);
      if (plan.annualSku !== null) localSkus.add(plan.annualSku);
    }

    expect([...localSkus].sort()).toEqual([...serverSkus.keys()].sort());
    expect(serverSkus.get(TOPUP_CATALOG.sku)).toEqual({
      amountCents: TOPUP_CATALOG.priceEgp * 100,
      currency: "EGP",
      billingPeriod: "monthly",
      creditGrant: TOPUP_CATALOG.credits,
      requiresPaidSubscription: TOPUP_CATALOG.requiresPaidSubscription,
    });
    for (const plan of PLAN_CATALOG) assertPlanMatchesServer(plan, serverSkus);
    assertDictionaryMatchesCatalog();
  });

  it("keeps content/i18n/seo files clean (<= 400 LOC, zero any, zero legacy/ui imports, zero src tests)", () => {
    const files = [
      ...walk(resolve(WEB_ROOT, "src/content")),
      ...walk(resolve(WEB_ROOT, "src/lib/i18n")),
      ...walk(resolve(WEB_ROOT, "src/lib/seo")),
      resolve(WEB_ROOT, "src/app/sitemap.ts"),
      resolve(WEB_ROOT, "src/app/robots.ts"),
      resolve(WEB_ROOT, "src/app/manifest.ts"),
    ];
    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(rel).not.toMatch(/\.test\./);
      expect(src.split(/\r?\n/).length, rel).toBeLessThanOrEqual(400);
      expect(src, rel).not.toMatch(/\bas\s+any\b|:\s*any\b|\bas\s+unknown\s+as\b/);
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(src, rel).not.toMatch(/\/features\//);
      expect(src, rel).not.toMatch(/early-access\.png/);
    }
  });
});
