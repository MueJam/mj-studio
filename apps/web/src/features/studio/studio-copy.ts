"use client";

import { createContext, createElement, type ReactNode, useContext } from "react";

export type StudioUiLocale = "en" | "ar";

export interface StudioUiCopy {
  readonly locale: StudioUiLocale;
  readonly home: string;
  readonly projects: string;
  readonly media: string;
  readonly transcript: string;
  readonly recipes: string;
  readonly ai: string;
  readonly code: string;
  readonly settings: string;
  readonly help: string;
  readonly exportCta: string;
  readonly diff: string;
  readonly canvas: string;
  readonly clip: string;
  readonly track: string;
  readonly duration: string;
  readonly extractAudio: string;
  readonly soundRemoved: string;
  readonly transformAndSpeed: string;
  readonly audioAndDucking: string;
  readonly muteClipAudio: string;
  readonly selectClipPrompt: string;
  readonly searchMedia: string;
  readonly importMedia: string;
  readonly sortRecent: string;
  readonly sortName: string;
  readonly sortDuration: string;
  readonly mediaHint: string;
  readonly savedLocally: string;
  readonly inMemory: string;
  readonly saving: string;
  readonly saveFailed: string;
  readonly videoTrack: string;
  readonly audioTrack: string;
  readonly captionsTrack: string;
  readonly binEmpty: string;
  readonly binNoMatch: string;
  readonly assetsCount: (visible: number, total: number) => string;
  readonly panels: {
    readonly voice: string;
    readonly director: string;
    readonly "ai-gen": string;
    readonly motion: string;
    readonly captions: string;
    readonly transitions: string;
    readonly thumbnail: string;
  };
}

const EN_COPY: StudioUiCopy = {
  locale: "en",
  home: "Home",
  projects: "Projects",
  media: "Media",
  transcript: "Transcript",
  recipes: "Recipes",
  ai: "AI",
  code: "Code",
  settings: "Settings",
  help: "Help",
  exportCta: "Export",
  diff: "Diff",
  canvas: "Canvas",
  clip: "Clip",
  track: "Track",
  duration: "Duration",
  extractAudio: "Extract Audio",
  soundRemoved: "Sound removed from video.",
  transformAndSpeed: "Transform & Speed",
  audioAndDucking: "Audio & Ducking",
  muteClipAudio: "Mute clip audio",
  selectClipPrompt: "Select a clip on the timeline to edit it.",
  searchMedia: "Search media…",
  importMedia: "Import media",
  sortRecent: "Recent",
  sortName: "Name",
  sortDuration: "Duration",
  mediaHint: "Drag a card onto the timeline, or use + to append it.",
  savedLocally: "Saved locally",
  inMemory: "In memory",
  saving: "Saving",
  saveFailed: "Save failed",
  videoTrack: "Video",
  audioTrack: "Audio",
  captionsTrack: "Captions",
  binEmpty: "No media yet. Import a video, audio clip or image, or drop files anywhere.",
  binNoMatch: "No clips match that search. Try another title or clear the field.",
  assetsCount: (v, t) => (v === t ? `${t} ${t === 1 ? "asset" : "assets"}` : `${v} of ${t}`),
  panels: {
    voice: "Voice",
    director: "Director",
    "ai-gen": "AI Gen",
    motion: "Motion",
    captions: "Captions",
    transitions: "FX",
    thumbnail: "Thumb",
  },
};

const AR_COPY: StudioUiCopy = {
  locale: "ar",
  home: "الرئيسية",
  projects: "المشاريع",
  media: "الوسائط",
  transcript: "النص",
  recipes: "الوصفات",
  ai: "الذكاء",
  code: "الكود",
  settings: "الإعدادات",
  help: "مساعدة",
  exportCta: "تصدير",
  diff: "المقارنة",
  canvas: "اللوحة",
  clip: "المقطع",
  track: "المسار",
  duration: "المدة",
  extractAudio: "استخراج الصوت",
  soundRemoved: "تمت إزالة الصوت من الفيديو.",
  transformAndSpeed: "التحويل والسرعة",
  audioAndDucking: "الصوت والخفض التلقائي",
  muteClipAudio: "كتم صوت المقطع",
  selectClipPrompt: "اختر مقطعاً على الخط الزمني لتعديله.",
  searchMedia: "ابحث في الوسائط…",
  importMedia: "استيراد ملف",
  sortRecent: "الأحدث",
  sortName: "الاسم",
  sortDuration: "المدة",
  mediaHint: "اسحب الملف إلى الخط الزمني أو اضغط + لإضافته.",
  savedLocally: "محفوظ محلياً",
  inMemory: "في الذاكرة",
  saving: "جارٍ الحفظ",
  saveFailed: "فشل الحفظ",
  videoTrack: "فيديو",
  audioTrack: "صوت",
  captionsTrack: "ترجمات",
  binEmpty: "لا توجد ملفات بعد. استورد فيديو أو صوتاً أو صورة أو أسقطها هنا.",
  binNoMatch: "لا توجد ملفات مطابقة للبحث.",
  assetsCount: (v, t) => (v === t ? `${t} ملف` : `${v} من ${t}`),
  panels: {
    voice: "الصوت",
    director: "المخرج",
    "ai-gen": "توليد AI",
    motion: "حركة",
    captions: "ترجمات",
    transitions: "مؤثرات",
    thumbnail: "مصغّرة",
  },
};

export function getStudioCopy(locale: StudioUiLocale): StudioUiCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}

const StudioLocaleContext = createContext<StudioUiLocale>("en");

export function StudioLocaleProvider({
  locale,
  children,
}: {
  readonly locale: StudioUiLocale;
  readonly children: ReactNode;
}) {
  return createElement(StudioLocaleContext.Provider, { value: locale }, children);
}

export function useStudioCopy(): StudioUiCopy {
  return getStudioCopy(useContext(StudioLocaleContext));
}
