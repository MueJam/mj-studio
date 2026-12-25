import { describe, expect, it } from "vitest";
import { DICTIONARIES } from "../../src/content";
import {
  checkDictionaryParity,
  formatCopyright,
  formatEgp,
  formatNumber,
  getDictionary,
  getNamespace,
  interpolate,
  isParityClean,
} from "../../src/lib/i18n";
import { collectLeafStrings } from "./test-utils";

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;
const EASTERN_INDIC_DIGIT_RE = /[\u0660-\u0669]/;
const AR_ALLOW_NON_ARABIC_PATHS = new Set(["common.switchLocaleShort"]);

describe("T-060 bilingual AR/EN dictionary parity and i18n helpers", () => {
  it("keeps 100% recursive key, type, non-empty, and placeholder parity between EN and AR", () => {
    const report = checkDictionaryParity(DICTIONARIES.en, DICTIONARIES.ar);
    expect(report).toEqual({
      missingInAr: [],
      extraInAr: [],
      emptyValues: [],
      placeholderMismatches: [],
      typeMismatches: [],
    });
    expect(isParityClean(report)).toBe(true);
    const nullVsObj = checkDictionaryParity({ a: null }, { a: {} });
    expect(isParityClean(nullVsObj)).toBe(false);
    expect(nullVsObj.typeMismatches).toHaveLength(1);
  });

  it("uses native Arabic script across user-facing AR strings (excluding explicit English switcher label)", () => {
    const leaves = collectLeafStrings(DICTIONARIES.ar);
    expect(leaves.length).toBeGreaterThan(80);
    for (const [path, value] of leaves) {
      if (AR_ALLOW_NON_ARABIC_PATHS.has(path)) continue;
      // Footer hrefs are URL paths, not user-facing copy.
      if (path.endsWith(".href") || path.endsWith(".id")) continue;
      expect(ARABIC_SCRIPT_RE.test(value), `AR missing Arabic script at ${path}: ${value}`).toBe(
        true,
      );
    }
  });

  it("locks the four-job Edit/Speak/Enhance/Publish vocabulary in both locales", () => {
    expect(getNamespace("en", "glossary")).toMatchObject({
      editVerb: "Edit",
      speakVerb: "Speak",
      enhanceVerb: "Enhance",
      publishVerb: "Publish",
    });
    expect(getNamespace("ar", "glossary")).toMatchObject({
      editVerb: "حرّر",
      speakVerb: "انطق",
      enhanceVerb: "حسّن",
      publishVerb: "انشر",
    });
    expect(getDictionary("en").nav.edit).toBe("Edit");
    expect(getDictionary("ar").nav.edit).toBe("حرّر");
  });

  it("interpolates in a single pass and throws loudly on missing keys", () => {
    expect(
      interpolate("Hello {a}, keep {b}", {
        a: "{b}",
        b: "WORLD",
      }),
    ).toBe("Hello {b}, keep WORLD");
    expect(() => interpolate("Save {amount} per year", {})).toThrow(/Missing i18n interpolation/);
  });

  it("formats EGP and numbers with Western tabular digits in both EN and AR", () => {
    const enPrice = formatEgp(499, "en");
    const arPrice = formatEgp(499, "ar");
    const arAnnual = formatEgp(4_990, "ar");
    expect(enPrice).toContain("499");
    expect(arPrice).toContain("499");
    expect(arAnnual).toContain("4,990");
    expect(EASTERN_INDIC_DIGIT_RE.test(arPrice)).toBe(false);
    expect(EASTERN_INDIC_DIGIT_RE.test(arAnnual)).toBe(false);
    expect(formatNumber(1_800, "ar")).toContain("1,800");
    expect(EASTERN_INDIC_DIGIT_RE.test(formatNumber(1_800, "ar"))).toBe(false);
  });

  it("derives copyright year dynamically instead of hardcoding 2026", () => {
    const en = formatCopyright(getDictionary("en").common.copyrightTemplate, 2031);
    const ar = formatCopyright(getDictionary("ar").common.copyrightTemplate, 2031);
    expect(en).toContain("2031");
    expect(ar).toContain("2031");
    expect(getDictionary("en").common.copyrightTemplate).not.toContain("2026");
    expect(getDictionary("ar").common.copyrightTemplate).not.toContain("2026");
  });
});
