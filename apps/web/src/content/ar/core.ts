import type {
  CommonCopy,
  GlossaryTerms,
  ManifestCopy,
  NavCopy,
  SystemCopy,
} from "../../lib/i18n/types";

export const AR_GLOSSARY: GlossaryTerms = {
  editVerb: "حرّر",
  editNoun: "التحرير",
  speakVerb: "انطق",
  speakNoun: "الصوت",
  enhanceVerb: "حسّن",
  enhanceNoun: "التحسين",
  publishVerb: "انشر",
  publishNoun: "النشر",
  localFirst: "محلي أولاً",
};

export const AR_COMMON: CommonCopy = {
  brand: "استوديو معجم",
  skipToContent: "انتقل إلى المحتوى",
  switchLocaleLabel: "التبديل إلى اللغة الإنجليزية",
  switchLocaleShort: "English",
  liveBadge: "متاح",
  betaBadge: "تجريبي",
  loading: "جاري التحميل…",
  retry: "إعادة المحاولة",
  backHome: "العودة إلى الرئيسية",
  openStudio: "افتح الاستوديو",
  browserScopeNote:
    "يعمل محرر الاستوديو المحلي على إصدار حديث من Chrome أو Edge لسطح المكتب مع تفعيل WebGPU وWebCodecs وSharedArrayBuffer.",
  copyrightTemplate: "© {year} استوديو معجم. تحرير محلي من المتصفح صُنع في القاهرة.",
};

export const AR_NAV: NavCopy = {
  primaryLabel: "التنقل الرئيسي",
  footerLabel: "روابط التذييل",
  home: "الرئيسية",
  edit: "حرّر",
  agencies: "للوكالات",
  recipes: "الوصفات",
  pricing: "الأسعار",
  docs: "الأدلة",
  about: "عن معجم",
  signIn: "تسجيل الدخول",
  createAccount: "إنشاء حساب",
  footerGroups: [
    {
      title: "المنتج",
      links: [
        { label: "حرّر", href: "/edit" },
        { label: "الوصفات", href: "/recipes" },
        { label: "للوكالات", href: "/for-agencies" },
        { label: "الأسعار", href: "/pricing" },
        { label: "افتح الاستوديو", href: "/studio" },
      ],
    },
    {
      title: "المراجع",
      links: [
        { label: "الأدلة", href: "/docs" },
        { label: "عن معجم", href: "/about" },
      ],
    },
    {
      title: "الحساب",
      links: [
        { label: "تسجيل الدخول", href: "/sign-in" },
        { label: "إنشاء حساب", href: "/sign-up" },
        { label: "نسيت كلمة المرور", href: "/forgot-password" },
      ],
    },
  ],
};

export const AR_MANIFEST: ManifestCopy = {
  name: "استوديو معجم",
  shortName: "معجم",
  description:
    "استوديو فيديو محلي يعمل في المتصفح من القاهرة لقص الخط الزمني وتحرير النصوص المستوردة وتطبيق وصفات التحرير.",
};

export const AR_SYSTEM: SystemCopy = {
  notFoundTitle: "الصفحة غير موجودة",
  notFoundBody: "لم نتمكن من العثور على الصفحة التي تبحث عنها. ارجع للرئيسية أو افتح الاستوديو.",
  methodNotAllowedTitle: "الطريقة غير مدعومة",
  methodNotAllowedBody: "تقبل هذه الصفحة طلبات GET وHEAD فقط.",
  errorTitle: "حدث خطأ غير متوقع",
  errorBody: "واجهنا مشكلة أثناء تحميل الصفحة. جرّب مرة أخرى بعد قليل.",
  globalErrorTitle: "خطأ في التطبيق",
  globalErrorBody: "تعذر إكمال عرض الصفحة. أعد التحميل للبدء من جديد.",
  offlineTitle: "يبدو أنك غير متصل بالإنترنت",
  offlineBody: "تحقق من اتصالك وأعد المحاولة للوصول إلى ميزات الحساب.",
  forbiddenTitle: "غير مسموح بالدخول",
  forbiddenBody: "ليست لديك صلاحية لعرض هذه الصفحة.",
};
