export const colors = [
  { name: "Paper", token: "--paper", value: "#F6F0E6", role: "Page background" },
  { name: "Raised paper", token: "--paper-raised", value: "#FBF8F2", role: "Cards and panels" },
  { name: "Deep paper", token: "--paper-deep", value: "#EFE7DA", role: "Alternate bands" },
  { name: "Ink", token: "--ink", value: "#1B1714", role: "Primary text and dark slabs" },
  { name: "Muted ink", token: "--ink-muted", value: "#6B625B", role: "Secondary text" },
  { name: "Iris", token: "--iris", value: "#4300DB", role: "Primary action, links and focus" },
  { name: "Iris soft", token: "--iris-soft", value: "#EEE9FF", role: "Quiet action fills" },
  { name: "Cobalt", token: "--cobalt", value: "#1F408A", role: "Editorial accent (paper only)" },
  {
    name: "Cobalt deep",
    token: "--cobalt-deep",
    value: "#16306A",
    role: "Accent text on soft fills",
  },
  {
    name: "Cobalt soft",
    token: "--cobalt-soft",
    value: "#E4EBF6",
    role: "Editorial tint and bands",
  },
  { name: "Oxblood", token: "--oxblood", value: "#5C1B21", role: "Editorial dark band" },
  {
    name: "Rose paper",
    token: "--on-oxblood-muted",
    value: "#F3E2D6",
    role: "Secondary text on oxblood",
  },
  { name: "Stage", token: "--stage", value: "#111113", role: "Video and timeline" },
  { name: "On dark", token: "--on-dark", value: "#F6F0E6", role: "Text on ink and oxblood" },
];

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): string {
  const lighter = Math.max(luminance(a), luminance(b));
  const darker = Math.min(luminance(a), luminance(b));
  return ((lighter + 0.05) / (darker + 0.05)).toFixed(2);
}

export const contrastPairs = [
  { label: "Ink on paper", fg: "#1B1714", bg: "#F6F0E6" },
  { label: "Muted ink on paper", fg: "#6B625B", bg: "#F6F0E6" },
  { label: "Iris on paper", fg: "#4300DB", bg: "#F6F0E6" },
  { label: "White on iris", fg: "#FFFFFF", bg: "#4300DB" },
  { label: "Cobalt on paper", fg: "#1F408A", bg: "#F6F0E6" },
  { label: "Cobalt on raised paper", fg: "#1F408A", bg: "#FBF8F2" },
  { label: "Cobalt on deep paper", fg: "#1F408A", bg: "#EFE7DA" },
  { label: "Cobalt deep on cobalt soft", fg: "#16306A", bg: "#E4EBF6" },
  { label: "White on cobalt", fg: "#FFFFFF", bg: "#1F408A" },
  { label: "Paper on stage", fg: "#F6F0E6", bg: "#111113" },
  { label: "Muted paper on stage", fg: "#BEB4A9", bg: "#111113" },
  { label: "Paper on oxblood", fg: "#F6F0E6", bg: "#5C1B21" },
  { label: "Rose paper on oxblood", fg: "#F3E2D6", bg: "#5C1B21" },
  { label: "Iris on ink — never use", fg: "#4300DB", bg: "#1B1714" },
  { label: "Cobalt on ink — never use", fg: "#1F408A", bg: "#1B1714" },
];

export const typeSpecimens = [
  { name: "Display XL", className: "spec-display-xl", sample: "Ship it weekly." },
  { name: "Display MD", className: "spec-display-md", sample: "Video is a language." },
  { name: "Display SM", className: "spec-display-sm", sample: "A calmer cutting room." },
  {
    name: "Body",
    className: "spec-body",
    sample: "Cut the dead air. Keep the good stuff. Approve every edit before it lands.",
  },
  { name: "Small", className: "spec-small", sample: "Planned launch pricing · No card today" },
  { name: "Mono label", className: "spec-mono", sample: "FAST SHORTS · RECIPE" },
];
