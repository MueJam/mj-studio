export type HarnessLocale = "ar" | "en";

export interface HarnessCopy {
  readonly header: {
    readonly title: string;
    readonly lead: string;
  };
  readonly buttons: {
    readonly heading: string;
    readonly primary: string;
    readonly secondary: string;
    readonly ghost: string;
    readonly danger: string;
    readonly disabled: string;
    readonly save: string;
    readonly saving: string;
    readonly addItem: string;
    readonly settings: string;
  };
  readonly fields: {
    readonly heading: string;
    readonly projectName: string;
    readonly projectDescription: string;
    readonly projectPlaceholder: string;
    readonly email: string;
    readonly emailError: string;
    readonly emailInvalidValue: string;
    readonly format: string;
    readonly formatDescription: string;
    readonly locked: string;
    readonly lockedValue: string;
  };
  readonly tabs: {
    readonly heading: string;
    readonly label: string;
    readonly overview: string;
    readonly overviewContent: string;
    readonly details: string;
    readonly detailsContent: string;
    readonly disabled: string;
    readonly disabledContent: string;
  };
  readonly overlays: {
    readonly heading: string;
    readonly openDialog: string;
    readonly dialogTitle: string;
    readonly dialogDescription: string;
    readonly cancel: string;
    readonly confirm: string;
    readonly dialogBody: string;
    readonly close: string;
    readonly openSheet: string;
    readonly sheetTitle: string;
    readonly sheetBody: string;
    readonly bottomSheet: string;
    readonly bottomSheetTitle: string;
    readonly bottomSheetBody: string;
    readonly openMenu: string;
    readonly menuLabel: string;
    readonly rename: string;
    readonly duplicate: string;
    readonly gridView: string;
    readonly delete: string;
    readonly tooltipDetail: string;
    readonly tooltipTarget: string;
    readonly showToast: string;
    readonly notifications: string;
    readonly saved: string;
    readonly savedBody: string;
    readonly dismiss: string;
  };
  readonly content: {
    readonly heading: string;
    readonly badgeInfo: string;
    readonly badgeSuccess: string;
    readonly badgeWarning: string;
    readonly badgeError: string;
    readonly badgeOffline: string;
    readonly infoTitle: string;
    readonly infoBody: string;
    readonly successTitle: string;
    readonly successBody: string;
    readonly warningTitle: string;
    readonly warningBody: string;
    readonly errorTitle: string;
    readonly errorBody: string;
    readonly offlineTitle: string;
    readonly offlineBody: string;
    readonly accordionLabel: string;
    readonly accordionFirstTitle: string;
    readonly accordionFirstBody: string;
    readonly accordionSecondTitle: string;
    readonly accordionSecondBody: string;
    readonly accordionDisabledTitle: string;
    readonly accordionDisabledBody: string;
    readonly tableCaption: string;
    readonly tableProject: string;
    readonly tableStatus: string;
    readonly tableRowProject: string;
    readonly tableRowStatus: string;
    readonly progressExport: string;
    readonly progressPreparing: string;
    readonly progressWorking: string;
    readonly emptyTitle: string;
    readonly emptyDescription: string;
    readonly newProject: string;
    readonly loadErrorTitle: string;
    readonly loadErrorDescription: string;
    readonly retry: string;
    readonly offlineStateTitle: string;
    readonly offlineStateDescription: string;
    readonly mediaReadyLabel: string;
    readonly mediaReadyCaption: string;
    readonly mediaAlt: string;
    readonly mediaLoadingLabel: string;
    readonly mediaErrorLabel: string;
    readonly mediaErrorFallback: string;
    readonly mediaEmptyLabel: string;
    readonly mediaEmptyFallback: string;
  };
  readonly dark: {
    readonly heading: string;
    readonly primary: string;
    readonly secondary: string;
    readonly live: string;
    readonly error: string;
    readonly projectName: string;
    readonly projectError: string;
    readonly offlineTitle: string;
    readonly offlineBody: string;
  };
}

const EN_COPY: HarnessCopy = {
  header: {
    title: "Cairo Print design system",
    lead: "Component, state, RTL/LTR and accessibility harness.",
  },
  buttons: {
    heading: "Buttons",
    primary: "Primary action",
    secondary: "Secondary",
    ghost: "Ghost",
    danger: "Delete",
    disabled: "Disabled",
    save: "Save",
    saving: "Saving…",
    addItem: "Add item",
    settings: "Settings",
  },
  fields: {
    heading: "Fields",
    projectName: "Project name",
    projectDescription: "Shown only on this device.",
    projectPlaceholder: "Cairo cut",
    email: "Email",
    emailError: "Enter a valid email address.",
    emailInvalidValue: "not-an-email",
    format: "Format",
    formatDescription: "Output format for the export.",
    locked: "Locked field",
    lockedValue: "Locked",
  },
  tabs: {
    heading: "Tabs",
    label: "Project sections",
    overview: "Overview",
    overviewContent: "Overview panel content.",
    details: "Details",
    detailsContent: "Details panel content.",
    disabled: "Disabled",
    disabledContent: "Hidden",
  },
  overlays: {
    heading: "Overlays",
    openDialog: "Open dialog",
    dialogTitle: "Dialog title",
    dialogDescription: "Dialog description",
    cancel: "Cancel",
    confirm: "Confirm",
    dialogBody: "Dialog body content.",
    close: "Close",
    openSheet: "Open sheet",
    sheetTitle: "Sheet title",
    sheetBody: "Sheet body content.",
    bottomSheet: "Bottom sheet",
    bottomSheetTitle: "Bottom sheet title",
    bottomSheetBody: "Bottom sheet content.",
    openMenu: "Open menu",
    menuLabel: "Actions",
    rename: "Rename",
    duplicate: "Duplicate",
    gridView: "Grid view",
    delete: "Delete",
    tooltipDetail: "Tooltip detail",
    tooltipTarget: "Tooltip target",
    showToast: "Show toast",
    notifications: "Notifications",
    saved: "Saved",
    savedBody: "Changes are stored on this device.",
    dismiss: "Dismiss notification",
  },
  content: {
    heading: "Content and states",
    badgeInfo: "Info",
    badgeSuccess: "Live",
    badgeWarning: "Beta",
    badgeError: "Error",
    badgeOffline: "Offline",
    infoTitle: "Info notice",
    infoBody: "Informational message.",
    successTitle: "Success notice",
    successBody: "Saved successfully.",
    warningTitle: "Warning notice",
    warningBody: "Check the export settings.",
    errorTitle: "Error notice",
    errorBody: "Could not save changes.",
    offlineTitle: "Offline notice",
    offlineBody: "Reconnect to sync.",
    accordionLabel: "FAQ",
    accordionFirstTitle: "First section",
    accordionFirstBody: "First panel content.",
    accordionSecondTitle: "Second section",
    accordionSecondBody: "Second panel content.",
    accordionDisabledTitle: "Disabled section",
    accordionDisabledBody: "Unavailable",
    tableCaption: "Recent projects",
    tableProject: "Project",
    tableStatus: "Status",
    tableRowProject: "Cairo cut",
    tableRowStatus: "Draft",
    progressExport: "Export progress",
    progressPreparing: "Preparing media",
    progressWorking: "Working…",
    emptyTitle: "No projects yet",
    emptyDescription: "Create a project to start editing.",
    newProject: "New project",
    loadErrorTitle: "Could not load",
    loadErrorDescription: "Check your connection and try again.",
    retry: "Retry",
    offlineStateTitle: "You are offline",
    offlineStateDescription: "Local edits will stay on this device.",
    mediaReadyLabel: "Ready media preview",
    mediaReadyCaption: "16:9 media frame",
    mediaAlt: "Muejam mark",
    mediaLoadingLabel: "Loading media preview",
    mediaErrorLabel: "Failed media preview",
    mediaErrorFallback: "Media unavailable",
    mediaEmptyLabel: "Empty media preview",
    mediaEmptyFallback: "No media selected",
  },
  dark: {
    heading: "Dark Studio scope",
    primary: "Primary action",
    secondary: "Secondary",
    live: "Live",
    error: "Error",
    projectName: "Project name",
    projectError: "Required field.",
    offlineTitle: "Offline",
    offlineBody: "Reconnect to sync changes.",
  },
};

const AR_COPY: HarnessCopy = {
  header: {
    title: "نظام تصميم الطباعة القاهرية",
    lead: "مرجع للمكوّنات والحالات واتجاهي RTL/LTR وإمكانية الوصول.",
  },
  buttons: {
    heading: "الأزرار",
    primary: "إجراء رئيسي",
    secondary: "ثانوي",
    ghost: "شفاف",
    danger: "حذف",
    disabled: "معطّل",
    save: "حفظ",
    saving: "جارٍ الحفظ…",
    addItem: "إضافة عنصر",
    settings: "الإعدادات",
  },
  fields: {
    heading: "الحقول",
    projectName: "اسم المشروع",
    projectDescription: "يظهر على هذا الجهاز فقط.",
    projectPlaceholder: "مقطع القاهرة",
    email: "البريد الإلكتروني",
    emailError: "أدخل بريدًا إلكترونيًا صالحًا.",
    emailInvalidValue: "بريد-غير-صالح",
    format: "الصيغة",
    formatDescription: "صيغة الملف عند التصدير.",
    locked: "حقل مقفل",
    lockedValue: "مقفل",
  },
  tabs: {
    heading: "التبويبات",
    label: "أقسام المشروع",
    overview: "نظرة عامة",
    overviewContent: "محتوى لوحة النظرة العامة.",
    details: "التفاصيل",
    detailsContent: "محتوى لوحة التفاصيل.",
    disabled: "معطّل",
    disabledContent: "مخفي",
  },
  overlays: {
    heading: "الطبقات",
    openDialog: "فتح نافذة حوار",
    dialogTitle: "عنوان الحوار",
    dialogDescription: "وصف الحوار",
    cancel: "إلغاء",
    confirm: "تأكيد",
    dialogBody: "محتوى نافذة الحوار.",
    close: "إغلاق",
    openSheet: "فتح لوحة جانبية",
    sheetTitle: "عنوان اللوحة الجانبية",
    sheetBody: "محتوى اللوحة الجانبية.",
    bottomSheet: "لوحة سفلية",
    bottomSheetTitle: "عنوان اللوحة السفلية",
    bottomSheetBody: "محتوى اللوحة السفلية.",
    openMenu: "فتح القائمة",
    menuLabel: "إجراءات",
    rename: "إعادة تسمية",
    duplicate: "تكرار",
    gridView: "عرض شبكي",
    delete: "حذف",
    tooltipDetail: "تفصيل التلميح",
    tooltipTarget: "هدف التلميح",
    showToast: "إظهار إشعار",
    notifications: "الإشعارات",
    saved: "تم الحفظ",
    savedBody: "التغييرات محفوظة على هذا الجهاز.",
    dismiss: "إغلاق الإشعار",
  },
  content: {
    heading: "المحتوى والحالات",
    badgeInfo: "معلومات",
    badgeSuccess: "متاح",
    badgeWarning: "تجريبي",
    badgeError: "خطأ",
    badgeOffline: "دون اتصال",
    infoTitle: "ملاحظة معلوماتية",
    infoBody: "رسالة توضيحية.",
    successTitle: "ملاحظة نجاح",
    successBody: "تم الحفظ بنجاح.",
    warningTitle: "ملاحظة تحذير",
    warningBody: "تحقق من إعدادات التصدير.",
    errorTitle: "ملاحظة خطأ",
    errorBody: "تعذّر حفظ التغييرات.",
    offlineTitle: "ملاحظة دون اتصال",
    offlineBody: "أعد الاتصال للمزامنة.",
    accordionLabel: "الأسئلة الشائعة",
    accordionFirstTitle: "القسم الأول",
    accordionFirstBody: "محتوى اللوحة الأولى.",
    accordionSecondTitle: "القسم الثاني",
    accordionSecondBody: "محتوى اللوحة الثانية.",
    accordionDisabledTitle: "قسم معطّل",
    accordionDisabledBody: "غير متاح",
    tableCaption: "المشاريع الأخيرة",
    tableProject: "المشروع",
    tableStatus: "الحالة",
    tableRowProject: "مقطع القاهرة",
    tableRowStatus: "مسودة",
    progressExport: "تقدم التصدير",
    progressPreparing: "تجهيز الوسائط",
    progressWorking: "جارٍ العمل…",
    emptyTitle: "لا توجد مشاريع بعد",
    emptyDescription: "أنشئ مشروعًا لبدء التحرير.",
    newProject: "مشروع جديد",
    loadErrorTitle: "تعذّر التحميل",
    loadErrorDescription: "تحقق من اتصالك ثم أعد المحاولة.",
    retry: "إعادة المحاولة",
    offlineStateTitle: "أنت دون اتصال",
    offlineStateDescription: "ستبقى التعديلات المحلية على هذا الجهاز.",
    mediaReadyLabel: "معاينة وسائط جاهزة",
    mediaReadyCaption: "إطار وسائط 16:9",
    mediaAlt: "شعار معجم",
    mediaLoadingLabel: "جارٍ تحميل معاينة الوسائط",
    mediaErrorLabel: "فشل تحميل معاينة الوسائط",
    mediaErrorFallback: "الوسائط غير متاحة",
    mediaEmptyLabel: "معاينة وسائط فارغة",
    mediaEmptyFallback: "لم يتم اختيار وسائط",
  },
  dark: {
    heading: "نطاق الاستوديو الداكن",
    primary: "إجراء رئيسي",
    secondary: "ثانوي",
    live: "متاح",
    error: "خطأ",
    projectName: "اسم المشروع",
    projectError: "حقل مطلوب.",
    offlineTitle: "دون اتصال",
    offlineBody: "أعد الاتصال لمزامنة التغييرات.",
  },
};

export function getHarnessCopy(locale: HarnessLocale): HarnessCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}
