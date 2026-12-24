import type { Locale } from "./locale";
import type { Messages } from "./messages-types";

export type {
  AdminPaymentsMessages,
  AuthMessages,
  CheckoutMessages,
  MarketingMessages,
  Messages,
  NavMessages,
  PageCopy,
} from "./messages-types";

const EN_MESSAGES: Messages = {
  brandName: "Muejam Studio",
  nav: {
    home: "Home",
    pricing: "Pricing",
    recipes: "Recipes",
    docs: "Docs",
    about: "About",
    compare: "Compare",
    contact: "Contact",
    creators: "Creators",
    signIn: "Sign in",
    signUp: "Create account",
  },
  auth: {
    login: "Sign in",
    register: "Create account",
    forgotPassword: "Forgot password",
  },
  marketing: {
    about: {
      eyebrow: "Company",
      title: "Built in Cairo for exact, fast editing",
      description:
        "Muejam Studio combines local-first WebGPU editing with bilingual Arabic and English voice workflows.",
      missionTitle: "Our mission",
      missionBody:
        "Give creators deterministic frame-accurate timelines, zero-drift captions, and transparent EGP pricing without cloud bottlenecks.",
    },
    compare: {
      eyebrow: "Compare",
      title: "How Muejam Studio compares",
      description:
        "Side-by-side overview of local-first architecture, RTL Arabic captions, and transparent billing.",
      tableCaption: "Feature comparison across video and voice editors",
    },
    contact: {
      eyebrow: "Contact",
      title: "Talk to the Muejam Studio team",
      description:
        "Questions about billing, creator partnerships, enterprise licensing, or technical support? Send us a note.",
      emailLabel: "Work email",
      topicLabel: "Topic",
      messageLabel: "Message",
      submitLabel: "Send message",
      sentNotice: "Your message has been prepared for support review.",
    },
    docs: {
      eyebrow: "Documentation",
      title: "Studio guides & SDK reference",
      description:
        "Learn exact Flicks timing, Arabic RTL caption styling, Editing Recipes, and billing webhooks.",
      quickstartTitle: "Quickstart",
      apiTitle: "Platform & SDK",
    },
    legal: {
      eyebrow: "Legal",
      title: "Policies & compliance",
      description:
        "Plain-language terms, privacy commitments, voice consent policy, and Egyptian payment disclosures.",
      updatedLabel: "Last updated: December 24, 2026",
      summaryTitle: "Key commitments",
    },
    tts: {
      eyebrow: "Product",
      title: "Arabic & English Text-to-Speech",
      description:
        "Generate expressive Modern Standard Arabic, Egyptian dialect, and English narration synced directly to your timeline.",
      highlightTitle: "Timeline-ready synthesis",
    },
    voiceCloning: {
      eyebrow: "Product",
      title: "Consent-first Voice Cloning",
      description:
        "Create verified speaker profiles with explicit consent verification and instant narration updates.",
      consentTitle: "Safety & consent controls",
    },
    contentCreators: {
      eyebrow: "Solutions",
      title: "For Content Creators",
      description:
        "Cut dead air from transcripts, apply bilingual captions across 9:16 and 16:9, and export locally.",
      workflowTitle: "Creator workflow",
    },
    marketers: {
      eyebrow: "Solutions",
      title: "For Marketers & Growth Teams",
      description:
        "Scale localized Arabic and English campaign variants with Brand Kits and repeatable Editing Recipes.",
      campaignTitle: "Campaign velocity",
    },
    creatorsDirectory: {
      eyebrow: "Creators",
      title: "Featured Creators",
      description:
        "Explore podcasters, educators, and filmmakers building bilingual video series with Muejam Studio.",
      viewProfileLabel: "View profile",
    },
    creatorProfile: {
      eyebrow: "Creator Profile",
      title: "Creator Showcase",
      description: "Featured workflow, preferred formats, and published Arabic/English recipes.",
      backToDirectory: "Back to creators directory",
    },
  },
  checkout: {
    eyebrow: "Billing",
    checkoutTitle: "Complete your EGP checkout",
    checkoutDescription:
      "Pay securely via Paymob (card or mobile wallet), Central Pay reference, or submit a manual transfer receipt.",
    successTitle: "Payment received",
    successDescription:
      "Your credits and plan status update as soon as the payment webhook or manual review is confirmed.",
    subscriptionTitle: "Manage subscription",
    subscriptionDescription:
      "Review your active EGP plan tier, billing cycle, and recent payment confirmations.",
    planLabel: "Plan",
    methodLabel: "Payment method",
    paymobLabel: "Paymob (Card / Mobile Wallet)",
    centralPayLabel: "Central Pay (Fawry / InstaPay)",
    manualReceiptLabel: "Manual Bank Receipt",
    walletLabel: "Mobile wallet number",
    receiptRefLabel: "Transfer or receipt reference",
    submitLabel: "Continue to payment",
    backToBilling: "Back to Billing",
    goToProjects: "Go to Projects",
  },
  adminPayments: {
    eyebrow: "Admin · MFA Required",
    title: "Payments Review Console",
    description:
      "Review pending EGP payment sessions and manual transfer receipts. Requires verified admin role and MFA.",
    filterLabel: "Filter by status",
    statusAll: "All statuses",
    statusPending: "Pending",
    statusManualReview: "Manual review",
    statusApproved: "Approved",
    statusRejected: "Rejected",
    tableCaption: "Payment sessions awaiting or completing review",
    noteLabel: "Review note",
    approveLabel: "Approve",
    rejectLabel: "Reject",
    refreshLabel: "Refresh",
    emptyTitle: "No payment sessions found",
    emptyBody: "Try switching the status filter or check back once new checkouts are submitted.",
    forbiddenMessage:
      "Access denied (403): Admin role with verified MFA is required to view or review payments.",
    loadErrorMessage: "Unable to load payment sessions. Please try again.",
    reviewSuccessMessage: "Payment decision saved successfully.",
  },
};

const AR_MESSAGES: Messages = {
  brandName: "استوديو معجم",
  nav: {
    home: "الرئيسية",
    pricing: "الأسعار",
    recipes: "القوالب",
    docs: "التوثيق",
    about: "عن الاستوديو",
    compare: "المقارنة",
    contact: "تواصل معنا",
    creators: "صُنّاع المحتوى",
    signIn: "تسجيل الدخول",
    signUp: "إنشاء حساب",
  },
  auth: {
    login: "تسجيل الدخول",
    register: "إنشاء حساب",
    forgotPassword: "نسيت كلمة المرور",
  },
  marketing: {
    about: {
      eyebrow: "الشركة",
      title: "مصمم في القاهرة لمونتاج دقيق وسريع",
      description:
        "يجمع استوديو معجم بين التحرير المحلي عبر WebGPU وأدوات الصوت العربية والإنجليزية.",
      missionTitle: "رسالتنا",
      missionBody:
        "تمكين صُنّاع المحتوى من خط زمني دقيق وترجمة بلا انزياح وتسعير شفاف بالجنيه المصري.",
    },
    compare: {
      eyebrow: "المقارنة",
      title: "مقارنة استوديو معجم",
      description: "مقارنة واضحة للمعمارية المحلية، دعم اللغة العربية RTL، والفوترة الشفافة.",
      tableCaption: "مقارنة الميزات بين محررات الفيديو والصوت",
    },
    contact: {
      eyebrow: "تواصل معنا",
      title: "تحدّث مع فريق استوديو معجم",
      description: "هل لديك سؤال حول الفوترة أو الشراكات أو الدعم الفني؟ أرسل لنا رسالة.",
      emailLabel: "البريد الإلكتروني",
      topicLabel: "الموضوع",
      messageLabel: "الرسالة",
      submitLabel: "إرسال الرسالة",
      sentNotice: "تم تجهيز رسالتك لمراجعة فريق الدعم.",
    },
    docs: {
      eyebrow: "التوثيق",
      title: "أدلة الاستوديو ومرجع SDK",
      description: "تعرّف على التوقيت الدقيق، تنسيق الترجمة العربية RTL، القوالب، وروابط الدفع.",
      quickstartTitle: "البدء السريع",
      apiTitle: "المنصة و SDK",
    },
    legal: {
      eyebrow: "قانوني",
      title: "السياسات والامتثال",
      description: "شروط الاستخدام، الخصوصية، سياسة موافقة الصوت، وإفصاحات الدفع بالجنيه المصري.",
      updatedLabel: "آخر تحديث: 24 ديسمبر 2026",
      summaryTitle: "الالتزامات الأساسية",
    },
    tts: {
      eyebrow: "المنتج",
      title: "تحويل النص إلى كلام بالعربية والإنجليزية",
      description: "ولّد تعليقاً صوتياً بالفصحى واللهجة المصرية والإنجليزية متزامناً مع الخط الزمني.",
      highlightTitle: "توليد متزامن مع الخط الزمني",
    },
    voiceCloning: {
      eyebrow: "المنتج",
      title: "استنساخ الصوت بموافقة صريحة",
      description: "أنشئ ملفات أصوات موثّقة مع التحقق من الموافقة وتحديث التعليق الصوتي فوراً.",
      consentTitle: "ضوابط الأمان والموافقة",
    },
    contentCreators: {
      eyebrow: "الحلول",
      title: "لصُنّاع المحتوى",
      description:
        "اقطع الصمت من النص، وأضف ترجمة ثنائية اللغة لمقاسات 9:16 و16:9، وصدّر الفيديو محلياً.",
      workflowTitle: "سير عمل صانع المحتوى",
    },
    marketers: {
      eyebrow: "الحلول",
      title: "لفرق التسويق والنمو",
      description: "أنتج نسخاً عربية وإنجليزية من حملاتك بسرعة عبر هويات العلامة والقوالب الجاهزة.",
      campaignTitle: "سرعة إنتاج الحملات",
    },
    creatorsDirectory: {
      eyebrow: "صُنّاع المحتوى",
      title: "مبدعون مميزون",
      description:
        "استكشف صنّاع البودكاست والمدربين والمخرجين الذين يبنون سلاسل ثنائية اللغة مع معجم.",
      viewProfileLabel: "عرض الملف",
    },
    creatorProfile: {
      eyebrow: "ملف مبدع",
      title: "عرض أعمال المبدع",
      description: "سير العمل المفضل، المقاسات المعتادة، والقوالب المنشورة بالعربية والإنجليزية.",
      backToDirectory: "العودة إلى دليل المبدعين",
    },
  },
  checkout: {
    eyebrow: "الفوترة",
    checkoutTitle: "إتمام الدفع بالجنيه المصري",
    checkoutDescription:
      "ادفع بأمان عبر Paymob (بطاقة أو محفظة إلكترونية) أو Central Pay أو ارفع مرجع إيصال تحويل يدوي.",
    successTitle: "تم استلام الدفع",
    successDescription: "يتم تحديث رصيدك وحالة خطتك فور تأكيد إشعار الدفع أو المراجعة اليدوية.",
    subscriptionTitle: "إدارة الاشتراك",
    subscriptionDescription:
      "راجع خطتك الحالية بالجنيه المصري ودورة الفوترة وتأكيدات الدفع الأخيرة.",
    planLabel: "الخطة",
    methodLabel: "وسيلة الدفع",
    paymobLabel: "Paymob (بطاقة / محفظة إلكترونية)",
    centralPayLabel: "Central Pay (فوري / إنستاباي)",
    manualReceiptLabel: "إيصال تحويل بنكي يدوي",
    walletLabel: "رقم المحفظة الإلكترونية",
    receiptRefLabel: "رقم مرجع التحويل أو الإيصال",
    submitLabel: "المتابعة للدفع",
    backToBilling: "العودة للفوترة",
    goToProjects: "الذهاب للمشاريع",
  },
  adminPayments: {
    eyebrow: "الإدارة · يتطلب MFA",
    title: "لوحة مراجعة المدفوعات",
    description:
      "راجع جلسات الدفع المعلقة وإيصالات التحويل اليدوي بالجنيه المصري. يتطلب صلاحية مشرف مفعّلة بـ MFA.",
    filterLabel: "تصفية حسب الحالة",
    statusAll: "جميع الحالات",
    statusPending: "قيد الانتظار",
    statusManualReview: "مراجعة يدوية",
    statusApproved: "مقبول",
    statusRejected: "مرفوض",
    tableCaption: "جلسات الدفع بانتظار المراجعة أو المكتملة",
    noteLabel: "ملاحظة المراجعة",
    approveLabel: "اعتماد",
    rejectLabel: "رفض",
    refreshLabel: "تحديث",
    emptyTitle: "لا توجد جلسات دفع",
    emptyBody: "جرّب تغيير تصفية الحالة أو عد لاحقاً بعد إرسال طلبات دفع جديدة.",
    forbiddenMessage:
      "تم رفض الوصول (403): يلزم دور مشرف مع تحقق ثنائي (MFA) لعرض أو مراجعة المدفوعات.",
    loadErrorMessage: "تعذر تحميل جلسات الدفع. يرجى المحاولة مرة أخرى.",
    reviewSuccessMessage: "تم حفظ قرار مراجعة الدفع بنجاح.",
  },
};

export const MESSAGES: Readonly<Record<Locale, Messages>> = {
  en: EN_MESSAGES,
  ar: AR_MESSAGES,
};

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}
