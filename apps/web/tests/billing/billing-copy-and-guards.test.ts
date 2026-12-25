import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BILLING_PRODUCTS } from "../../src/modules/billing/billing-catalog";
import { getBillingCopy } from "../../src/modules/billing/billing-copy";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const BILLING_DIR = join(WEB_ROOT, "src/modules/billing");
const EDGE_CATALOG = resolve(WEB_ROOT, "../edge-api/src/routes/billing/catalog.ts");
const PHYSICAL_DIR = /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r)-/;

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

describe("T-068 billing copy parity, static guards & edge catalog parity", () => {
  it("has complete EN/AR key parity with non-empty values", () => {
    const en = getBillingCopy("en");
    const ar = getBillingCopy("ar");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(en[key].trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(ar[key].trim().length, `ar.${key}`).toBeGreaterThan(0);
    }
  });

  it("passes LOC, inline-style, @muejam/ui, logical RTL & zero query-total trust guards", () => {
    const files = listFiles(BILLING_DIR);
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const lines = content.split(/\r?\n/).length;
      const cap = file.endsWith(".tsx") ? 150 : 400;
      expect(lines, `${file} (${lines} lines)`).toBeLessThanOrEqual(cap);
      expect(content, `${file} inline style`).not.toContain("style={{");
      expect(content, `${file} @muejam/ui`).not.toContain("@muejam/ui");
      if (file.endsWith(".tsx")) {
        expect(PHYSICAL_DIR.test(content), `${file} physical dir class`).toBe(false);
      }
    }
    const returnView = readFileSync(join(BILLING_DIR, "payment-return-view.tsx"), "utf8");
    expect(returnView).not.toMatch(/searchParams|useSearchParams|window\.location\.search/);
    const checkoutView = readFileSync(join(BILLING_DIR, "checkout-view.tsx"), "utf8");
    expect(checkoutView).not.toMatch(/amountCents\s*=\s*.*raw|price\s*=\s*.*query/i);
    expect(readFileSync(join(BILLING_DIR, "billing-hub-view.tsx"), "utf8")).toMatch(
      /<a\s+href=\{`\/\$\{locale\}\/pricing`\}/,
    );
  });

  it("matches every SKU, piaster amount & credit grant in edge-api catalog.ts via node:fs", () => {
    const src = readFileSync(EDGE_CATALOG, "utf8");
    for (const product of Object.values(BILLING_PRODUCTS)) {
      const skuPattern = new RegExp(`["']?${product.sku}["']?\\s*:\\s*\\{[\\s\\S]*?\\}`, "m");
      const block = src.match(skuPattern)?.[0];
      expect(block, `missing ${product.sku} in edge-api catalog.ts`).toBeDefined();
      const amountMatch = block?.match(/amountCents:\s*([\d_]+)/);
      expect(Number(amountMatch?.[1]?.replaceAll("_", ""))).toBe(product.amountCents);
      const creditMatch = block?.match(/creditGrant:\s*([\d_]+)/);
      expect(Number(creditMatch?.[1]?.replaceAll("_", ""))).toBe(product.creditGrant);
    }
  });
});
