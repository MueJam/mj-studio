import { type DurationFlicks, durationFlicks, secondsToFlicks } from "./flicks";

export const MOTION_PACK_IDS = [
  "business",
  "education",
  "finance",
  "gaming",
  "marketing",
  "podcast",
] as const;

export type MotionPackId = (typeof MOTION_PACK_IDS)[number];

export const MOTION_ITEM_CATEGORIES = ["callout", "icon", "shape", "sticker", "badge"] as const;

export type MotionItemCategory = (typeof MOTION_ITEM_CATEGORIES)[number];

export interface MotionPackItem {
  readonly id: string;
  readonly packId: MotionPackId;
  readonly category: MotionItemCategory;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly defaultDurationFlicks: DurationFlicks;
  readonly accentColorHex: string;
  readonly tags: readonly string[];
  readonly componentId: string;
}

export interface MotionPack {
  readonly id: MotionPackId;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly accentColorHex: string;
  readonly items: readonly MotionPackItem[];
}

function freezeItem(
  packId: MotionPackId,
  slug: string,
  category: MotionItemCategory,
  labelEn: string,
  labelAr: string,
  durationSec: number,
  accentColorHex: string,
  tags: readonly string[],
): MotionPackItem {
  return Object.freeze({
    id: `${packId}-${slug}`,
    packId,
    category,
    labelEn,
    labelAr,
    defaultDurationFlicks: durationFlicks(secondsToFlicks(durationSec)),
    accentColorHex,
    tags: Object.freeze([...tags]),
    componentId: `pack.${packId}.${slug}`,
  });
}

function freezePack(pack: MotionPack): MotionPack {
  return Object.freeze({
    ...pack,
    items: Object.freeze([...pack.items]),
  });
}

const BUSINESS_PACK = freezePack({
  id: "business",
  nameEn: "Business",
  nameAr: "الأعمال",
  descriptionEn: "Clean corporate lower-thirds, KPI callouts, and milestone badges.",
  descriptionAr: "عناصر رسومية أنيقة للعروض التقديمية ومؤشرات الأداء والاجتماعات.",
  accentColorHex: "#2563EB",
  items: [
    freezeItem(
      "business",
      "kpi-callout",
      "callout",
      "KPI Callout",
      "بطاقة مؤشر أداء",
      3,
      "#2563EB",
      ["kpi", "metric"],
    ),
    freezeItem(
      "business",
      "briefcase-icon",
      "icon",
      "Executive Briefcase",
      "أيقونة حقيبة أعمال",
      2,
      "#1D4ED8",
      ["office", "exec"],
    ),
    freezeItem("business", "divider-bar", "shape", "Accent Divider", "فاصل هندسي", 1.5, "#3B82F6", [
      "line",
      "layout",
    ]),
    freezeItem(
      "business",
      "verified-stamp",
      "sticker",
      "Approved Stamp",
      "ملصق معتمد",
      2,
      "#0EA5E9",
      ["stamp", "approval"],
    ),
    freezeItem(
      "business",
      "speaker-badge",
      "badge",
      "Speaker Title",
      "شارة المتحدث",
      4,
      "#1E40AF",
      ["lower-third", "role"],
    ),
  ],
});

const EDUCATION_PACK = freezePack({
  id: "education",
  nameEn: "Education",
  nameAr: "التعليم",
  descriptionEn: "Lesson callouts, chalk highlights, step counters, and quiz badges.",
  descriptionAr: "وسائل إيضاح تعليمية وعناوين دروس وشارات الاختبارات السريعة.",
  accentColorHex: "#0D9488",
  items: [
    freezeItem(
      "education",
      "key-takeaway",
      "callout",
      "Key Takeaway",
      "خلاصة الدرس",
      4,
      "#0D9488",
      ["lesson", "summary"],
    ),
    freezeItem("education", "bulb-icon", "icon", "Idea Lightbulb", "أيقونة فكرة", 2, "#14B8A6", [
      "idea",
      "tip",
    ]),
    freezeItem(
      "education",
      "highlight-underline",
      "shape",
      "Highlighter Sweep",
      "تسطير تفاعلي",
      1.5,
      "#F59E0B",
      ["marker", "focus"],
    ),
    freezeItem(
      "education",
      "check-sticker",
      "sticker",
      "Correct Check",
      "ملصق إجابة صحيحة",
      2,
      "#10B981",
      ["quiz", "check"],
    ),
    freezeItem("education", "step-badge", "badge", "Step Counter", "شارة الخطوة", 3, "#0F766E", [
      "step",
      "number",
    ]),
  ],
});

const FINANCE_PACK = freezePack({
  id: "finance",
  nameEn: "Finance",
  nameAr: "المال والأعمال",
  descriptionEn: "Market tickers, growth arrows, portfolio callouts, and currency badges.",
  descriptionAr: "مؤشرات الأسواق والأسهم وبطاقات النمو المالي والعملات.",
  accentColorHex: "#059669",
  items: [
    freezeItem(
      "finance",
      "growth-callout",
      "callout",
      "Growth Metric",
      "بطاقة نمو مالي",
      3.5,
      "#059669",
      ["roi", "growth"],
    ),
    freezeItem("finance", "chart-icon", "icon", "Trend Chart", "أيقونة رسم بياني", 2.5, "#10B981", [
      "stocks",
      "trend",
    ]),
    freezeItem(
      "finance",
      "ticker-strip",
      "shape",
      "Ticker Ribbon",
      "شريط أخبار مالي",
      4,
      "#047857",
      ["ticker", "bar"],
    ),
    freezeItem("finance", "bull-sticker", "sticker", "Bullish Arrow", "ملصق صعود", 2, "#22C55E", [
      "up",
      "market",
    ]),
    freezeItem("finance", "currency-badge", "badge", "Currency Tag", "شارة العملة", 3, "#065F46", [
      "price",
      "fx",
    ]),
  ],
});

const GAMING_PACK = freezePack({
  id: "gaming",
  nameEn: "Gaming",
  nameAr: "الألعاب",
  descriptionEn: "High-energy kill-feed callouts, HUD frames, emotes, and rank badges.",
  descriptionAr: "إطارات حماسية وشارات الرتب ومؤثرات البث المباشر للألعاب.",
  accentColorHex: "#7C3AED",
  items: [
    freezeItem("gaming", "combo-callout", "callout", "Combo Alert", "تنبيه كومبو", 2.5, "#7C3AED", [
      "hud",
      "combo",
    ]),
    freezeItem(
      "gaming",
      "controller-icon",
      "icon",
      "Gamepad Pulse",
      "أيقونة ذراع تحكم",
      2,
      "#8B5CF6",
      ["gamepad", "esports"],
    ),
    freezeItem("gaming", "neon-frame", "shape", "Neon HUD Frame", "إطار نيون", 4, "#A855F7", [
      "neon",
      "border",
    ]),
    freezeItem("gaming", "gg-sticker", "sticker", "GG Emote", "ملصق GG", 1.5, "#EC4899", [
      "emote",
      "win",
    ]),
    freezeItem("gaming", "rank-badge", "badge", "Pro Rank Shield", "شارة الرتبة", 3, "#6D28D9", [
      "rank",
      "level",
    ]),
  ],
});

const MARKETING_PACK = freezePack({
  id: "marketing",
  nameEn: "Marketing",
  nameAr: "التسويق",
  descriptionEn: "Conversion CTAs, discount stickers, social proof cards, and promo badges.",
  descriptionAr: "دعوات لاتخاذ إجراء وملصقات العروض وبطاقات التقييم والترويج.",
  accentColorHex: "#E11D48",
  items: [
    freezeItem(
      "marketing",
      "cta-callout",
      "callout",
      "Swipe CTA Card",
      "بطاقة دعوة للإجراء",
      3,
      "#E11D48",
      ["cta", "promo"],
    ),
    freezeItem(
      "marketing",
      "megaphone-icon",
      "icon",
      "Launch Megaphone",
      "أيقونة إعلان",
      2,
      "#F43F5E",
      ["launch", "announce"],
    ),
    freezeItem(
      "marketing",
      "burst-shape",
      "shape",
      "Radial Burst",
      "شكل انفجار دعائي",
      2,
      "#FB7185",
      ["burst", "sale"],
    ),
    freezeItem(
      "marketing",
      "discount-sticker",
      "sticker",
      "Hot Offer Tag",
      "ملصق عرض خاص",
      2.5,
      "#F97316",
      ["offer", "discount"],
    ),
    freezeItem(
      "marketing",
      "social-badge",
      "badge",
      "Follow Handle",
      "شارة حساب التواصل",
      3.5,
      "#BE123C",
      ["social", "handle"],
    ),
  ],
});

const PODCAST_PACK = freezePack({
  id: "podcast",
  nameEn: "Podcast",
  nameAr: "البودكاست",
  descriptionEn: "Guest intro cards, live waveform icons, chapter bars, and episode badges.",
  descriptionAr: "بطاقات تعريف الضيوف وموجات الصوت وفواصل الفصول وشارات الحلقات.",
  accentColorHex: "#D97706",
  items: [
    freezeItem(
      "podcast",
      "quote-callout",
      "callout",
      "Pull Quote Card",
      "بطاقة اقتباس",
      4,
      "#D97706",
      ["quote", "clip"],
    ),
    freezeItem(
      "podcast",
      "mic-icon",
      "icon",
      "Studio Mic Wave",
      "أيقونة ميكروفون",
      2.5,
      "#F59E0B",
      ["mic", "audio"],
    ),
    freezeItem("podcast", "chapter-bar", "shape", "Chapter Progress", "شريط الفصول", 4, "#B45309", [
      "chapter",
      "progress",
    ]),
    freezeItem(
      "podcast",
      "on-air-sticker",
      "sticker",
      "On Air Pill",
      "ملصق على الهواء",
      2.5,
      "#EF4444",
      ["live", "recording"],
    ),
    freezeItem(
      "podcast",
      "episode-badge",
      "badge",
      "Episode Number",
      "شارة رقم الحلقة",
      3.5,
      "#92400E",
      ["episode", "guest"],
    ),
  ],
});

/** Six curated Studio Motion Packs (deeply frozen, QuickJS-safe). */
export const MOTION_PACKS: readonly MotionPack[] = Object.freeze([
  BUSINESS_PACK,
  EDUCATION_PACK,
  FINANCE_PACK,
  GAMING_PACK,
  MARKETING_PACK,
  PODCAST_PACK,
]);

const PACK_BY_ID: Readonly<Record<string, MotionPack>> = Object.freeze(
  Object.fromEntries(MOTION_PACKS.map((pack) => [pack.id, pack])),
);

const ALL_ITEMS: readonly MotionPackItem[] = Object.freeze(
  MOTION_PACKS.flatMap((pack) => pack.items),
);

const ITEM_BY_ID: Readonly<Record<string, MotionPackItem>> = Object.freeze(
  Object.fromEntries(ALL_ITEMS.map((item) => [item.id, item])),
);

/** Look up one of the 6 Studio Motion Packs by its canonical id. */
export function getMotionPackById(id: string): MotionPack | undefined {
  return Object.hasOwn(PACK_BY_ID, id) ? PACK_BY_ID[id] : undefined;
}

/** List frozen motion pack items optionally filtered by pack id and/or item category. */
export function listMotionPackItems(
  packId?: MotionPackId,
  category?: MotionItemCategory,
): readonly MotionPackItem[] {
  const source = packId === undefined ? ALL_ITEMS : (getMotionPackById(packId)?.items ?? []);
  if (category === undefined) {
    return source;
  }
  return Object.freeze(source.filter((item) => item.category === category));
}

/** Look up a curated motion pack item by its globally unique item id. */
export function findMotionPackItem(itemId: string): MotionPackItem | undefined {
  return Object.hasOwn(ITEM_BY_ID, itemId) ? ITEM_BY_ID[itemId] : undefined;
}
