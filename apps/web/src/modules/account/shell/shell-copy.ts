import type { Locale } from "../../../lib/locale";

export interface ShellCopy {
  readonly sidebarNavLabel: string;
  readonly bottomNavLabel: string;
  readonly breadcrumbsLabel: string;
  readonly accountMenuLabel: string;
  readonly moreSheetLabel: string;
  readonly moreSheetTitle: string;
  readonly closeLabel: string;
  readonly navTools: string;
  readonly navYoutube: string;
  readonly commandPaletteTrigger: string;
  readonly commandPaletteShort: string;
  readonly commandPaletteTitle: string;
  readonly commandPalettePlaceholder: string;
  readonly commandPaletteEmpty: string;
  readonly commandPaletteResultsLabel: string;
  readonly commandGroupNav: string;
  readonly commandGroupActions: string;
  readonly signOutBusy: string;
  readonly signOutError: string;
  readonly studioShort: string;
  readonly mfaRequiredTitle: string;
  readonly mfaRequiredBody: string;
  readonly backToProjects: string;
  readonly reloadAction: string;
}

const EN_SHELL_COPY: ShellCopy = {
  sidebarNavLabel: "Workspace sidebar navigation",
  bottomNavLabel: "Mobile workspace navigation",
  breadcrumbsLabel: "Breadcrumbs",
  accountMenuLabel: "Account menu",
  moreSheetLabel: "More",
  moreSheetTitle: "More workspace options",
  closeLabel: "Close panel",
  navTools: "AI Tools",
  navYoutube: "YouTube",
  commandPaletteTrigger: "Search commands",
  commandPaletteShort: "⌘K",
  commandPaletteTitle: "Command palette",
  commandPalettePlaceholder: "Jump to a section or action…",
  commandPaletteEmpty: "No matching commands.",
  commandPaletteResultsLabel: "Available commands",
  commandGroupNav: "Navigation",
  commandGroupActions: "Actions",
  signOutBusy: "Signing out…",
  signOutError: "Could not sign out at the moment. Please try again.",
  studioShort: "Studio",
  mfaRequiredTitle: "Admin MFA required",
  mfaRequiredBody:
    "This area requires an administrator account with verified two-factor authentication.",
  backToProjects: "Back to projects",
  reloadAction: "Reload page",
};

const AR_SHELL_COPY: ShellCopy = {
  sidebarNavLabel: "قائمة مساحة العمل الجانبية",
  bottomNavLabel: "التنقل السفلي لمساحة العمل",
  breadcrumbsLabel: "مسار التنقل",
  accountMenuLabel: "قائمة الحساب",
  moreSheetLabel: "المزيد",
  moreSheetTitle: "خيارات مساحة العمل",
  closeLabel: "إغلاق اللوحة",
  navTools: "أدوات الذكاء",
  navYoutube: "يوتيوب",
  commandPaletteTrigger: "بحث الأوامر",
  commandPaletteShort: "⌘K",
  commandPaletteTitle: "لوحة الأوامر",
  commandPalettePlaceholder: "انتقل إلى قسم أو إجراء…",
  commandPaletteEmpty: "لا توجد أوامر مطابقة.",
  commandPaletteResultsLabel: "الأوامر المتاحة",
  commandGroupNav: "التنقل",
  commandGroupActions: "إجراءات",
  signOutBusy: "جارٍ تسجيل الخروج…",
  signOutError: "تعذّر تسجيل الخروج حالياً. حاول مرة أخرى.",
  studioShort: "الاستوديو",
  mfaRequiredTitle: "مطلوب تحقق ثنائي للمشرف",
  mfaRequiredBody: "يتطلب هذا القسم حساب مشرف مع تفعيل والتحقق من المصادقة الثنائية.",
  backToProjects: "العودة إلى المشاريع",
  reloadAction: "إعادة التحميل",
};

export function getShellCopy(locale: Locale): ShellCopy {
  return locale === "ar" ? AR_SHELL_COPY : EN_SHELL_COPY;
}
