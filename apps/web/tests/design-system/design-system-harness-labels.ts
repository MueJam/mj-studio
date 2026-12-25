export interface HarnessTestLabels {
  readonly addItem: string;
  readonly tabOverview: string;
  readonly tabDetails: string;
  readonly openDialog: string;
  readonly closeDialog: string;
  readonly dialogBody: string;
  readonly openSheet: string;
  readonly bottomSheet: string;
  readonly sheetBody: string;
  readonly openMenu: string;
  readonly menuLabel: string;
  readonly tooltipTarget: string;
  readonly tooltipDetail: string;
  readonly showToast: string;
  readonly saved: string;
  readonly dismissToast: string;
  readonly mediaErrorFallback: string;
  readonly mediaEmptyFallback: string;
}

export const HARNESS_LABELS: Readonly<Record<"en" | "ar", HarnessTestLabels>> = {
  en: {
    addItem: "Add item",
    tabOverview: "Overview",
    tabDetails: "Details",
    openDialog: "Open dialog",
    closeDialog: "Close",
    dialogBody: "Dialog body content.",
    openSheet: "Open sheet",
    bottomSheet: "Bottom sheet",
    sheetBody: "Sheet body content.",
    openMenu: "Open menu",
    menuLabel: "Actions",
    tooltipTarget: "Tooltip target",
    tooltipDetail: "Tooltip detail",
    showToast: "Show toast",
    saved: "Saved",
    dismissToast: "Dismiss notification",
    mediaErrorFallback: "Media unavailable",
    mediaEmptyFallback: "No media selected",
  },
  ar: {
    addItem: "إضافة عنصر",
    tabOverview: "نظرة عامة",
    tabDetails: "التفاصيل",
    openDialog: "فتح نافذة حوار",
    closeDialog: "إغلاق",
    dialogBody: "محتوى نافذة الحوار.",
    openSheet: "فتح لوحة جانبية",
    bottomSheet: "لوحة سفلية",
    sheetBody: "محتوى اللوحة الجانبية.",
    openMenu: "فتح القائمة",
    menuLabel: "إجراءات",
    tooltipTarget: "هدف التلميح",
    tooltipDetail: "تفصيل التلميح",
    showToast: "إظهار إشعار",
    saved: "تم الحفظ",
    dismissToast: "إغلاق الإشعار",
    mediaErrorFallback: "الوسائط غير متاحة",
    mediaEmptyFallback: "لم يتم اختيار وسائط",
  },
};
