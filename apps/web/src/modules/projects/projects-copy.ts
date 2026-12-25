import type { Locale } from "../../lib/locale";

export interface ProjectsCopy {
  readonly brand: string;
  readonly heading: string;
  readonly lead: string;
  readonly countLabel: (count: number) => string;
  readonly searchLabel: string;
  readonly searchPlaceholder: string;
  readonly newProject: string;
  readonly openInStudio: string;
  readonly openDetail: string;
  readonly openCreationChat: string;
  readonly templatesLink: string;
  readonly rename: string;
  readonly delete: string;
  readonly close: string;
  readonly cancel: string;
  readonly save: string;
  readonly create: string;
  readonly creating: string;
  readonly saving: string;
  readonly deleting: string;
  readonly titleLabel: string;
  readonly titlePlaceholder: string;
  readonly descriptionLabel: string;
  readonly descriptionPlaceholder: string;
  readonly titleRequired: string;
  readonly createDialogTitle: string;
  readonly createDialogDesc: string;
  readonly renameDialogTitle: string;
  readonly deleteDialogTitle: string;
  readonly deleteDialogDesc: (name: string) => string;
  readonly confirmDelete: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly noMatchesTitle: string;
  readonly noMatchesBody: string;
  readonly clearSearch: string;
  readonly errorTitle: string;
  readonly errorBody: string;
  readonly retry: string;
  readonly limitTitle: string;
  readonly limitBody: string;
  readonly upgradeAction: string;
  readonly signedOutTitle: string;
  readonly signedOutBody: string;
  readonly signIn: string;
  readonly updatedLabel: string;
  readonly untitled: string;
  readonly loadingLabel: string;
  readonly homeLink: string;
  readonly pricingLink: string;
  readonly backToProjects: string;
  readonly usagePlanLabel: string;
  readonly usageCreditsLabel: string;
  readonly usageReservedLabel: string;
  readonly usageFreeRunsLabel: string;
  readonly wizardHeading: string;
  readonly wizardLead: string;
  readonly aspectLabel: string;
  readonly fpsLabel: string;
  readonly colorSpaceLabel: string;
  readonly sampleRateLabel: string;
  readonly templateSeedNotice: (name: string) => string;
  readonly templateUnavailableNotice: string;
  readonly detailHeading: string;
  readonly detailSpecsTitle: string;
  readonly detailNotFoundTitle: string;
  readonly detailNotFoundBody: string;
  readonly revisionLabel: string;
  readonly templatesHeading: string;
  readonly templatesLead: string;
  readonly templatesTabsLabel: string;
  readonly scopeAll: string;
  readonly scopeMine: string;
  readonly scopePublic: string;
  readonly categoryLabel: string;
  readonly categoryAll: string;
  readonly categoryLabels: Readonly<Record<string, string>>;
  readonly useTemplateAction: string;
  readonly duplicateTemplateAction: string;
  readonly templatesEmptyTitle: string;
  readonly templatesEmptyBody: string;
  readonly templatesUnavailableTitle: string;
  readonly templatesUnavailableBody: string;
  readonly deleteTemplateTitle: string;
  readonly deleteTemplateDesc: (name: string) => string;
}

const EN_COPY: ProjectsCopy = {
  brand: "Muejam Studio",
  heading: "Projects",
  lead: "Manage your edits, create a new timeline, and jump straight into the cutting room.",
  countLabel: (count) => `${count} ${count === 1 ? "project" : "projects"}`,
  searchLabel: "Search projects",
  searchPlaceholder: "Search by title or description…",
  newProject: "New project",
  openInStudio: "Open in Studio",
  openDetail: "Project details",
  openCreationChat: "Creation Chat",
  templatesLink: "Templates",
  rename: "Rename",
  delete: "Delete",
  close: "Close dialog",
  cancel: "Cancel",
  save: "Save changes",
  create: "Create project",
  creating: "Creating…",
  saving: "Saving…",
  deleting: "Deleting…",
  titleLabel: "Project title",
  titlePlaceholder: "e.g. Product Launch Reel",
  descriptionLabel: "Description",
  descriptionPlaceholder: "Optional notes about this edit",
  titleRequired: "Enter a project title.",
  createDialogTitle: "Create a new project",
  createDialogDesc: "Your project opens directly in the isolated Studio cutting room.",
  renameDialogTitle: "Rename project",
  deleteDialogTitle: "Delete project?",
  deleteDialogDesc: (name) =>
    `“${name}” and its associated cloud blocks and assets will be permanently removed.`,
  confirmDelete: "Delete project",
  emptyTitle: "No projects yet",
  emptyBody: "Create your first project to start editing video, voice, and captions.",
  noMatchesTitle: "No matching projects",
  noMatchesBody: "Try a different keyword or clear the search box.",
  clearSearch: "Clear search",
  errorTitle: "Could not load projects",
  errorBody: "Please check your connection and try again.",
  retry: "Retry",
  limitTitle: "Project limit reached",
  limitBody:
    "Your current plan has reached its project limit. View plans to upgrade without deleting existing work.",
  upgradeAction: "View plans & upgrade",
  signedOutTitle: "Sign in to view your projects",
  signedOutBody: "Your saved cloud projects and edits appear once you sign in to your account.",
  signIn: "Sign in",
  updatedLabel: "Updated",
  untitled: "Untitled project",
  loadingLabel: "Loading projects…",
  homeLink: "Home",
  pricingLink: "Plans",
  backToProjects: "Back to projects",
  usagePlanLabel: "Plan",
  usageCreditsLabel: "Available credits",
  usageReservedLabel: "Reserved",
  usageFreeRunsLabel: "Free runs",
  wizardHeading: "New project",
  wizardLead: "Choose your timeline format, frame rate, and color space.",
  aspectLabel: "Dimensions & aspect",
  fpsLabel: "Frame rate",
  colorSpaceLabel: "Color space",
  sampleRateLabel: "Audio sample rate",
  templateSeedNotice: (name) => `Pre-filled from template: ${name}.`,
  templateUnavailableNotice:
    "That template could not be loaded. You can still configure a new project manually.",
  detailHeading: "Project details",
  detailSpecsTitle: "Timeline specs",
  detailNotFoundTitle: "Project not found",
  detailNotFoundBody: "This project does not exist or belongs to another account.",
  revisionLabel: "Revision",
  templatesHeading: "Templates",
  templatesLead: "Reuse saved timelines or start from published project layouts.",
  templatesTabsLabel: "Template visibility filter",
  scopeAll: "All",
  scopeMine: "Mine",
  scopePublic: "Public",
  categoryLabel: "Category",
  categoryAll: "All categories",
  categoryLabels: {
    video: "Video",
    shorts: "Shorts",
    podcast: "Podcast",
    education: "Education",
    marketing: "Marketing",
    motion: "Motion",
    captions: "Captions",
    thumbnail: "Thumbnail",
    general: "General",
  },
  useTemplateAction: "Use template",
  duplicateTemplateAction: "Duplicate",
  templatesEmptyTitle: "No templates found",
  templatesEmptyBody: "No templates match this filter yet.",
  templatesUnavailableTitle: "Templates unavailable",
  templatesUnavailableBody:
    "Cloud templates API is not currently enabled on this server. You can still start a project from scratch or use local Recipes inside Studio.",
  deleteTemplateTitle: "Delete template?",
  deleteTemplateDesc: (name) => `“${name}” will be permanently deleted from your library.`,
};

const AR_COPY: ProjectsCopy = {
  brand: "استوديو معجم",
  heading: "المشاريع",
  lead: "أدِر مشاريعك، أنشئ مشروعاً جديداً، وانتقل مباشرةً إلى غرفة المونتاج.",
  countLabel: (count) => `${count} ${count === 1 ? "مشروع" : "مشاريع"}`,
  searchLabel: "ابحث في المشاريع",
  searchPlaceholder: "ابحث بالاسم أو الوصف…",
  newProject: "مشروع جديد",
  openInStudio: "افتح في الاستوديو",
  openDetail: "تفاصيل المشروع",
  openCreationChat: "محادثة الإنشاء",
  templatesLink: "القوالب",
  rename: "إعادة التسمية",
  delete: "حذف",
  close: "إغلاق النافذة",
  cancel: "إلغاء",
  save: "حفظ التغييرات",
  create: "إنشاء المشروع",
  creating: "جارٍ الإنشاء…",
  saving: "جارٍ الحفظ…",
  deleting: "جارٍ الحذف…",
  titleLabel: "اسم المشروع",
  titlePlaceholder: "مثال: فيديو إطلاق المنتج",
  descriptionLabel: "الوصف",
  descriptionPlaceholder: "ملاحظات اختيارية حول هذا المشروع",
  titleRequired: "أدخل اسم المشروع.",
  createDialogTitle: "إنشاء مشروع جديد",
  createDialogDesc: "سيُفتح المشروع مباشرةً داخل مساحة الاستوديو المعزولة.",
  renameDialogTitle: "تعديل بيانات المشروع",
  deleteDialogTitle: "حذف المشروع؟",
  deleteDialogDesc: (name) => `سيُحذف «${name}» مع مقاطعه وأصوله السحابية المرتبطة بشكل نهائي.`,
  confirmDelete: "تأكيد الحذف",
  emptyTitle: "لا توجد مشاريع بعد",
  emptyBody: "أنشئ مشروعك الأول للبدء في مونتاج الفيديو والصوت والترجمات.",
  noMatchesTitle: "لا توجد نتائج مطابقة",
  noMatchesBody: "جرّب كلمة بحث مختلفة أو امسح حقل البحث.",
  clearSearch: "مسح البحث",
  errorTitle: "تعذّر تحميل المشاريع",
  errorBody: "تحقّق من الاتصال وأعد المحاولة.",
  retry: "إعادة المحاولة",
  limitTitle: "وصلت إلى حدّ المشاريع المسموح به",
  limitBody:
    "وصلت خطتك الحالية إلى الحدّ الأقصى للمشاريع. اطّلع على الخطط للترقية دون حذف أعمالك الحالية.",
  upgradeAction: "عرض الخطط والترقية",
  signedOutTitle: "سجّل الدخول لعرض مشاريعك",
  signedOutBody: "تظهر مشاريعك السحابية وتعديلاتك فور تسجيل الدخول إلى حسابك.",
  signIn: "تسجيل الدخول",
  updatedLabel: "آخر تحديث",
  untitled: "مشروع بدون عنوان",
  loadingLabel: "جارٍ تحميل المشاريع…",
  homeLink: "الرئيسية",
  pricingLink: "الخطط",
  backToProjects: "العودة للمشاريع",
  usagePlanLabel: "الخطة",
  usageCreditsLabel: "الرصيد المتاح",
  usageReservedLabel: "المحجوز",
  usageFreeRunsLabel: "التشغيلات المجانية",
  wizardHeading: "مشروع جديد",
  wizardLead: "اختر أبعاد الخط الزمني ومعدل الإطارات ومساحة الألوان.",
  aspectLabel: "الأبعاد والنسبة",
  fpsLabel: "معدل الإطارات",
  colorSpaceLabel: "مساحة الألوان",
  sampleRateLabel: "معدل عينة الصوت",
  templateSeedNotice: (name) => `تمت التعبئة من القالب: ${name}.`,
  templateUnavailableNotice: "تعذّر تحميل القالب. يمكنك إعداد المشروع الجديد يدوياً.",
  detailHeading: "تفاصيل المشروع",
  detailSpecsTitle: "مواصفات الخط الزمني",
  detailNotFoundTitle: "المشروع غير موجود",
  detailNotFoundBody: "هذا المشروع غير موجود أو يتبع لحساب آخر.",
  revisionLabel: "المراجعة",
  templatesHeading: "القوالب",
  templatesLead: "أعد استخدام الخطوط الزمنية المحفوظة أو ابدأ من قالب منشور.",
  templatesTabsLabel: "تصفية القوالب",
  scopeAll: "الكل",
  scopeMine: "قوالبي",
  scopePublic: "عامة",
  categoryLabel: "التصنيف",
  categoryAll: "كل التصنيفات",
  categoryLabels: {
    video: "فيديو",
    shorts: "مقاطع قصيرة",
    podcast: "بودكاست",
    education: "تعليم",
    marketing: "تسويق",
    motion: "موشن جرافيك",
    captions: "ترجمة نصية",
    thumbnail: "صورة مصغّرة",
    general: "عام",
  },
  useTemplateAction: "استخدام القالب",
  duplicateTemplateAction: "نسخ",
  templatesEmptyTitle: "لا توجد قوالب",
  templatesEmptyBody: "لا توجد قوالب مطابقة للتصفية الحالية بعد.",
  templatesUnavailableTitle: "القوالب غير متاحة",
  templatesUnavailableBody:
    "واجهة القوالب السحابية غير مفعّلة حالياً على هذا الخادم. يمكنك بدء مشروع جديد أو استخدام الوصفات المحلية داخل الاستوديو.",
  deleteTemplateTitle: "حذف القالب؟",
  deleteTemplateDesc: (name) => `سيُحذف القالب «${name}» نهائياً من مكتبتك.`,
};

export function getProjectsCopy(locale: Locale): ProjectsCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}

export function formatProjectDate(iso: string, locale: Locale): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(ts));
}
