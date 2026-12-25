import type { Locale } from "../../../lib/locale";
import { ART_MANIFEST, type ArtAssetKey } from "../art";

export type FilmChapterId = "local" | "edit" | "recipes" | "preview";

export interface FilmChapter {
  readonly id: FilmChapterId;
  readonly startSec: number;
  readonly endSec: number;
  readonly assetKey: ArtAssetKey;
  readonly truthRef: string;
  readonly label: Readonly<Record<Locale, string>>;
  readonly caption: Readonly<Record<Locale, string>>;
  readonly badge: Readonly<Record<Locale, string>>;
}

export const FILM_TOTAL_SEC = 24;
export const FILM_TICK_MS = 1_000;
export const FILM_FIRST_FRAME_BUDGET_BYTES = 300 * 1024;

/**
 * 24-second web-native Cairo Print sequence (`local -> edit -> recipes -> preview`).
 * Every chapter maps strictly to Live rows in `docs/design/FRONTEND_TRUTH_MATRIX.md`
 * (`EDIT-01/02/04/06/07/08/09` and `PUBLISH-04`). Zero unshipped AI, voice, or export claims.
 */
export const FILM_CHAPTERS: readonly FilmChapter[] = Object.freeze([
  {
    id: "local",
    startSec: 0,
    endSec: 6,
    assetKey: "plateTiger",
    truthRef: "EDIT-01/02/04",
    label: { en: "Local", ar: "محلي" },
    badge: { en: "Local-first", ar: "محلي أولاً" },
    caption: {
      en: "Import raw clips directly into desktop Chromium and save locally in this browser.",
      ar: "استورد مقاطعك الخام مباشرة في متصفح كروميوم لسطح المكتب واحفظها محلياً على جهازك.",
    },
  },
  {
    id: "edit",
    startSec: 6,
    endSec: 12,
    assetKey: "illustrationEdit",
    truthRef: "EDIT-01/06/09",
    label: { en: "Edit", ar: "تحرير" },
    badge: { en: "Live", ar: "متاح" },
    caption: {
      en: "Cut, split, trim, undo/redo, edit transcript JSON, and review local timeline diffs.",
      ar: "قصّ وقسّم وتراجع وأعد وحرّر نص JSON وراجع فروق الخط الزمني محلياً.",
    },
  },
  {
    id: "recipes",
    startSec: 12,
    endSec: 18,
    assetKey: "plateRooftop",
    truthRef: "EDIT-07/08",
    label: { en: "Recipes", ar: "وصفات" },
    badge: { en: "Live", ar: "متاح" },
    caption: {
      en: "Apply starter JSON recipes offline or save and reuse account recipes across projects.",
      ar: "طبّق وصفات JSON الجاهزة دون اتصال أو احفظ وصفات حسابك وأعد استخدامها عبر المشاريع.",
    },
  },
  {
    id: "preview",
    startSec: 18,
    endSec: 24,
    assetKey: "plateDancer",
    truthRef: "PUBLISH-04",
    label: { en: "Preview", ar: "معاينة" },
    badge: { en: "Aspect preview", ar: "معاينة الأبعاد" },
    caption: {
      en: "Switch local stage preview framing across 16:9, 9:16, 1:1, and 4:5 before you edit.",
      ar: "بدّل معاينة أبعاد اللوحة محلياً بين 16:9 و9:16 و1:1 و4:5 قبل البدء بالتحرير.",
    },
  },
]);

export function chapterIndexAtSec(sec: number): number {
  const clamped = Math.max(0, Math.min(FILM_TOTAL_SEC - 1, Math.floor(sec)));
  const found = FILM_CHAPTERS.findIndex((c) => clamped >= c.startSec && clamped < c.endSec);
  return found === -1 ? 0 : found;
}

export function chapterAtIndex(index: number): FilmChapter {
  const chapter = FILM_CHAPTERS[index] ?? FILM_CHAPTERS[0];
  if (chapter === undefined) throw new Error("FILM_CHAPTERS must not be empty");
  return chapter;
}

export function advanceFilmSec(sec: number): number {
  const next = sec + 1;
  return next >= FILM_TOTAL_SEC ? 0 : next;
}

/** Reports poster + first-frame AVIF byte weight (768px desktop derivative). */
export function firstFrameBudgetBytes(): number {
  const firstAsset = ART_MANIFEST[FILM_CHAPTERS[0]?.assetKey ?? "plateTiger"];
  const desktopAvif = firstAsset.avif.find((d) => d.width === 768) ?? firstAsset.avif[0];
  return desktopAvif?.bytes ?? 0;
}

export function getFilmCopy(locale: Locale) {
  return locale === "ar"
    ? {
        regionLabel: "فيلم تعريفي: من الاستيراد المحلي إلى معاينة الأبعاد",
        playLabel: "تشغيل العرض",
        pauseLabel: "إيقاف العرض مؤقتاً",
        progressLabel: "تقدم الفيلم التعريفي",
        ctaLabel: "جرّب الاستوديو المحلي",
        reducedMotionNote: "العرض الثابت مفعّل احتراماً لتفضيل تقليل الحركة.",
      }
    : {
        regionLabel: "Hero film: from local import to aspect preview",
        playLabel: "Play film",
        pauseLabel: "Pause film",
        progressLabel: "Hero film progress",
        ctaLabel: "Try local Studio",
        reducedMotionNote: "Composed still shown for reduced motion preference.",
      };
}
