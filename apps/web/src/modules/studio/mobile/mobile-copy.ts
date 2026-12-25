import type { Locale } from "../../../lib/locale";

export interface MobileStudioCopy {
  readonly locale: Locale;
  readonly projects: string;
  readonly localBadge: string;
  readonly cloudBadge: string;
  readonly save: string;
  readonly saving: string;
  readonly savedPrefix: string;
  readonly error: string;
  readonly conflict: string;
  readonly reload: string;
  readonly themeLight: string;
  readonly themeDark: string;
  readonly prev: string;
  readonly play: string;
  readonly pause: string;
  readonly next: string;
  readonly split: string;
  readonly undo: string;
  readonly redo: string;
  readonly copy: string;
  readonly paste: string;
  readonly duplicate: string;
  readonly remove: string;
  readonly extractAudio: string;
  readonly inspector: string;
  readonly tracks: string;
  readonly media: string;
  readonly exportCta: string;
  readonly close: string;
  readonly timelineLabel: string;
  readonly clipActionsLabel: string;
  readonly dockLabel: string;
  readonly stageLabel: string;
  readonly gizmoLabel: string;
  readonly longPressActive: string;
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly panLabel: string;
  readonly selectClipPrompt: string;
  readonly trimStartMinus: string;
  readonly trimStartPlus: string;
  readonly trimEndMinus: string;
  readonly trimEndPlus: string;
  readonly aspectLabel: string;
  readonly qualityLabel: string;
  readonly qualityFull: string;
  readonly qualityHalf: string;
  readonly qualityQuarter: string;
  readonly muteTrack: string;
  readonly unmuteTrack: string;
  readonly hideTrack: string;
  readonly lockTrack: string;
  readonly removeTrack: string;
  readonly moveUp: string;
  readonly moveDown: string;
  readonly dragTrack: string;
  readonly importMedia: string;
  readonly appendClip: string;
  readonly uploadToCloud: string;
  readonly emptyMedia: string;
  readonly exportPreset: string;
  readonly exportNormToggle: string;
  readonly exportNormTarget: string;
  readonly exportUnavailable: string;
  readonly exportUnavailableNote: string;
  readonly exportInvalidLufs: string;
  readonly downloadJson: string;
  readonly videoTrack: string;
  readonly audioTrack: string;
  readonly captionsTrack: string;
}

const EN: MobileStudioCopy = {
  locale: "en",
  projects: "Projects",
  localBadge: "Local",
  cloudBadge: "Cloud",
  save: "Save",
  saving: "Saving…",
  savedPrefix: "Saved",
  error: "Save failed",
  conflict: "Conflict (409)",
  reload: "Reload",
  themeLight: "Light theme",
  themeDark: "Dark theme",
  prev: "Back 1 second",
  play: "Play",
  pause: "Pause",
  next: "Forward 1 second",
  split: "Split",
  undo: "Undo",
  redo: "Redo",
  copy: "Copy",
  paste: "Paste",
  duplicate: "Duplicate",
  remove: "Delete",
  extractAudio: "Extract audio",
  inspector: "Inspector",
  tracks: "Tracks",
  media: "Media",
  exportCta: "Export",
  close: "Close",
  timelineLabel: "Touch timeline",
  clipActionsLabel: "Clip actions",
  dockLabel: "Mobile Studio controls",
  stageLabel: "Program preview",
  gizmoLabel: "Transform handles",
  longPressActive: "Fine scrub",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  panLabel: "Pan timeline",
  selectClipPrompt: "Tap a clip on the timeline to inspect or trim it.",
  trimStartMinus: "Extend start",
  trimStartPlus: "Trim start",
  trimEndMinus: "Trim end",
  trimEndPlus: "Extend end",
  aspectLabel: "Aspect ratio",
  qualityLabel: "Preview quality",
  qualityFull: "Full",
  qualityHalf: "Half",
  qualityQuarter: "Quarter",
  muteTrack: "Mute track",
  unmuteTrack: "Unmute track",
  hideTrack: "Toggle visibility",
  lockTrack: "Toggle lock",
  removeTrack: "Remove track",
  moveUp: "Move up",
  moveDown: "Move down",
  dragTrack: "Drag to reorder track",
  importMedia: "Import media",
  appendClip: "Append",
  uploadToCloud: "Upload to Cloud",
  emptyMedia: "No media yet. Import video, audio, or images locally.",
  exportPreset: "Export preset",
  exportNormToggle: "Normalize audio loudness (BS.1770-4)",
  exportNormTarget: "Target LUFS",
  exportUnavailable: "Unavailable in this build",
  exportUnavailableNote:
    "Video encoding is not available in this build. Download a JSON backup below.",
  exportInvalidLufs: "Target LUFS must be between -30 and -5.",
  downloadJson: "Download JSON backup",
  videoTrack: "Video",
  audioTrack: "Audio",
  captionsTrack: "Captions",
};

const AR: MobileStudioCopy = {
  locale: "ar",
  projects: "المشاريع",
  localBadge: "محلي",
  cloudBadge: "سحابي",
  save: "حفظ",
  saving: "جارٍ الحفظ…",
  savedPrefix: "تم الحفظ",
  error: "تعذّر الحفظ",
  conflict: "تعارض (409)",
  reload: "تحديث",
  themeLight: "الوضع الفاتح",
  themeDark: "الوضع الداكن",
  prev: "العودة ثانية",
  play: "تشغيل",
  pause: "إيقاف مؤقت",
  next: "التقدم ثانية",
  split: "قص",
  undo: "تراجع",
  redo: "إعادة",
  copy: "نسخ",
  paste: "لصق",
  duplicate: "تكرار",
  remove: "حذف",
  extractAudio: "استخراج الصوت",
  inspector: "الفاحص",
  tracks: "المسارات",
  media: "الوسائط",
  exportCta: "تصدير",
  close: "إغلاق",
  timelineLabel: "الخط الزمني باللمس",
  clipActionsLabel: "إجراءات المقطع",
  dockLabel: "أدوات الاستوديو للهاتف",
  stageLabel: "معاينة الفيديو",
  gizmoLabel: "مقابض التحريك",
  longPressActive: "تمرير دقيق",
  zoomIn: "تكبير",
  zoomOut: "تصغير",
  panLabel: "تحريك الخط الزمني",
  selectClipPrompt: "اضغط على مقطع في الخط الزمني لتعديله أو قص أطرافه.",
  trimStartMinus: "تمديد البداية",
  trimStartPlus: "تقليص البداية",
  trimEndMinus: "تقليص النهاية",
  trimEndPlus: "تمديد النهاية",
  aspectLabel: "نسبة الأبعاد",
  qualityLabel: "جودة المعاينة",
  qualityFull: "كاملة",
  qualityHalf: "نصف",
  qualityQuarter: "ربع",
  muteTrack: "كتم المسار",
  unmuteTrack: "إلغاء كتم المسار",
  hideTrack: "إظهار أو إخفاء",
  lockTrack: "قفل أو فتح",
  removeTrack: "حذف المسار",
  moveUp: "تحريك لأعلى",
  moveDown: "تحريك لأسفل",
  dragTrack: "اسحب لإعادة ترتيب المسار",
  importMedia: "استيراد ملف",
  appendClip: "إضافة",
  uploadToCloud: "رفع للسحابة",
  emptyMedia: "لا توجد وسائط بعد. استورد فيديو أو صوتاً أو صورة محلياً.",
  exportPreset: "إعداد التصدير",
  exportNormToggle: "توحيد مستوى الصوت (BS.1770-4)",
  exportNormTarget: "المستوى المستهدف LUFS",
  exportUnavailable: "غير متاح في هذا البناء",
  exportUnavailableNote: "ترميز الفيديو غير متاح في هذا البناء. نزّل نسخة JSON الاحتياطية أدناه.",
  exportInvalidLufs: "يجب أن يكون المستوى بين -30 و -5 LUFS.",
  downloadJson: "تنزيل نسخة JSON",
  videoTrack: "فيديو",
  audioTrack: "صوت",
  captionsTrack: "ترجمات",
};

export function getMobileStudioCopy(locale: Locale): MobileStudioCopy {
  return locale === "ar" ? AR : EN;
}
