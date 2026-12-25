import type { Locale } from "../../lib/locale";

export interface BrandKitsCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly newKit: string;
  readonly createKit: string;
  readonly saveKit: string;
  readonly saving: string;
  readonly saved: string;
  readonly deleteKit: string;
  readonly confirmDeleteTitle: string;
  readonly confirmDeleteBody: string;
  readonly cancel: string;
  readonly applyToStudio: string;
  readonly nameLabel: string;
  readonly fontLabel: string;
  readonly primaryColorLabel: string;
  readonly accentColorLabel: string;
  readonly backgroundColorLabel: string;
  readonly captionPresetLabel: string;
  readonly logoLabel: string;
  readonly logoHint: string;
  readonly uploadLogo: string;
  readonly uploadingLogo: string;
  readonly logoUploaded: string;
  readonly logoInvalidType: string;
  readonly logoTooLarge: string;
  readonly invalidHex: string;
  readonly invalidName: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly unavailableTitle: string;
  readonly unavailableBody: string;
  readonly loadError: string;
  readonly saveError: string;
  readonly retry: string;
  readonly loading: string;
  readonly kitsListLabel: string;
  readonly captionPresets: Readonly<Record<string, string>>;
}

const EN: BrandKitsCopy = {
  title: "Brand Kits",
  subtitle: "Save your logo, fonts, palette, and caption style to apply directly inside Studio.",
  newKit: "New brand kit",
  createKit: "Create kit",
  saveKit: "Save changes",
  saving: "Saving…",
  saved: "Brand kit saved.",
  deleteKit: "Delete kit",
  confirmDeleteTitle: "Delete this brand kit?",
  confirmDeleteBody: "This removes the saved kit and its uploaded logo permanently.",
  cancel: "Cancel",
  applyToStudio: "Apply to Studio",
  nameLabel: "Kit name",
  fontLabel: "Primary font",
  primaryColorLabel: "Primary text color",
  accentColorLabel: "Accent color",
  backgroundColorLabel: "Background color",
  captionPresetLabel: "Caption preset",
  logoLabel: "Logo (PNG or WebP)",
  logoHint: "Max 256 KiB. Server verifies real PNG/WebP file bytes.",
  uploadLogo: "Upload logo",
  uploadingLogo: "Uploading…",
  logoUploaded: "Logo uploaded.",
  logoInvalidType: "Only PNG or WebP images are accepted.",
  logoTooLarge: "Image must be 256 KiB or smaller.",
  invalidHex: "Enter a 6-digit hex color like #1D4ED8.",
  invalidName: "Enter a brand kit name (1–120 characters).",
  emptyTitle: "No brand kits yet",
  emptyBody: "Create your first kit to keep logos, colors, and captions consistent.",
  unavailableTitle: "Brand Kits are unavailable on this backend",
  unavailableBody: "This server does not expose the Brand Kits API right now. Try again later.",
  loadError: "Could not load brand kits.",
  saveError: "Could not save changes. Please retry.",
  retry: "Retry",
  loading: "Loading brand kits…",
  kitsListLabel: "Saved brand kits",
  captionPresets: {
    "clean-bottom": "Clean bottom bar",
    "bold-highlight": "Bold highlight",
    "editorial-box": "Editorial box",
    "karaoke-pop": "Word-by-word pop",
  },
};

const AR: BrandKitsCopy = {
  title: "الهويات البصرية",
  subtitle: "احفظ الشعار والخطوط والألوان ونمط الترجمة لتطبيقها مباشرةً داخل الاستوديو.",
  newKit: "هوية جديدة",
  createKit: "إنشاء الهوية",
  saveKit: "حفظ التغييرات",
  saving: "جارٍ الحفظ…",
  saved: "تم حفظ الهوية البصرية.",
  deleteKit: "حذف الهوية",
  confirmDeleteTitle: "هل تريد حذف هذه الهوية؟",
  confirmDeleteBody: "سيُحذف سجل الهوية والشعار المرفوع نهائياً.",
  cancel: "إلغاء",
  applyToStudio: "تطبيق في الاستوديو",
  nameLabel: "اسم الهوية",
  fontLabel: "الخط الأساسي",
  primaryColorLabel: "لون النص الأساسي",
  accentColorLabel: "لون التمييز",
  backgroundColorLabel: "لون الخلفية",
  captionPresetLabel: "نمط الترجمة",
  logoLabel: "الشعار (PNG أو WebP)",
  logoHint: "الحد الأقصى 256 كيلوبايت. يتحقق الخادم من نوع الملف الحقيقي.",
  uploadLogo: "رفع الشعار",
  uploadingLogo: "جارٍ الرفع…",
  logoUploaded: "تم رفع الشعار.",
  logoInvalidType: "يُقبل فقط PNG أو WebP.",
  logoTooLarge: "يجب ألا يتجاوز حجم الصورة 256 كيلوبايت.",
  invalidHex: "أدخل لوناً سداسياً من 6 خانات مثل #1D4ED8.",
  invalidName: "أدخل اسماً للهوية (من 1 إلى 120 حرفاً).",
  emptyTitle: "لا توجد هويات بصرية بعد",
  emptyBody: "أنشئ أول هوية للحفاظ على تناسق الشعار والألوان والترجمة.",
  unavailableTitle: "خدمة الهويات غير متاحة على هذا الخادم",
  unavailableBody: "لا يعرض هذا الخادم واجهة الهويات البصرية حالياً. حاول لاحقاً.",
  loadError: "تعذّر تحميل الهويات البصرية.",
  saveError: "تعذّر حفظ التغييرات. حاول مجدداً.",
  retry: "إعادة المحاولة",
  loading: "جارٍ تحميل الهويات البصرية…",
  kitsListLabel: "الهويات المحفوظة",
  captionPresets: {
    "clean-bottom": "شريط سفلي هادئ",
    "bold-highlight": "إبراز عريض",
    "editorial-box": "صندوق تحريري",
    "karaoke-pop": "كلمة بكلمة",
  },
};

export function getBrandKitsCopy(locale: Locale): BrandKitsCopy {
  return locale === "ar" ? AR : EN;
}
