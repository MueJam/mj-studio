import type { Locale } from "../locale";

const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * Extracts sorted unique `{token}` placeholder names from a template string.
 */
export function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  return [...names].sort();
}

/**
 * Single-pass template interpolation: param values containing `{other}` are never re-expanded.
 * Throws loudly when any required placeholder key is missing.
 */
export function interpolate(
  template: string,
  params: Readonly<Record<string, string | number>>,
): string {
  return template.replace(PLACEHOLDER_RE, (_full, key: string) => {
    if (!Object.hasOwn(params, key)) {
      throw new Error(`Missing i18n interpolation param "${key}" in template: ${template}`);
    }
    return String(params[key]);
  });
}

function intlTagForLocale(locale: Locale): string {
  // Western tabular digits (`u-nu-latn`) align cleanly in JetBrains Mono across EN and AR pricing tables.
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-EG";
}

export function formatEgp(amountEgp: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTagForLocale(locale), {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(amountEgp);
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTagForLocale(locale)).format(value);
}

export function formatCopyright(
  template: string,
  year: number = new Date().getUTCFullYear(),
): string {
  return interpolate(template, { year: String(year) });
}
