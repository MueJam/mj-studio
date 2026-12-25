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
    "Your current plan has reached its project limit. Upgrade your plan to create more projects without deleting existing work.",
  upgradeAction: "View plans & upgrade",
  signedOutTitle: "Sign in to view your projects",
  signedOutBody: "Your saved cloud projects and edits appear once you sign in to your account.",
  signIn: "Sign in",
  updatedLabel: "Updated",
  untitled: "Untitled project",
  loadingLabel: "Loading projects…",
  homeLink: "Home",
  pricingLink: "Plans",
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
    "وصلت خطتك الحالية إلى الحدّ الأقصى للمشاريع. رقِّ خطتك لإنشاء مشاريع إضافية دون حذف أعمالك الحالية.",
  upgradeAction: "عرض الخطط والترقية",
  signedOutTitle: "سجّل الدخول لعرض مشاريعك",
  signedOutBody: "تظهر مشاريعك السحابية وتعديلاتك فور تسجيل الدخول إلى حسابك.",
  signIn: "تسجيل الدخول",
  updatedLabel: "آخر تحديث",
  untitled: "مشروع بدون عنوان",
  loadingLabel: "جارٍ تحميل المشاريع…",
  homeLink: "الرئيسية",
  pricingLink: "الخطط",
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
