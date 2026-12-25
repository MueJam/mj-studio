import type { Locale } from "../../lib/locale";

export interface CreationCopy {
  readonly heading: string;
  readonly lead: string;
  readonly backToProject: string;
  readonly openInStudio: string;
  readonly promptLabel: string;
  readonly promptPlaceholder: string;
  readonly promptRequired: string;
  readonly sendPrompt: string;
  readonly sending: string;
  readonly unavailableTitle: string;
  readonly unavailableBody: string;
  readonly insufficientCreditsTitle: string;
  readonly insufficientCreditsBody: string;
  readonly viewPlans: string;
  readonly conflictNotice: string;
  readonly errorNotice: string;
  readonly pause: string;
  readonly resume: string;
  readonly cancel: string;
  readonly retry: string;
  readonly steerLabel: string;
  readonly steerPlaceholder: string;
  readonly steerSend: string;
  readonly eventsHeading: string;
  readonly eventsEmpty: string;
  readonly storyboardHeading: string;
  readonly approveStoryboard: string;
  readonly requestRevision: string;
  readonly revisionRequested: string;
  readonly storyboardApproved: string;
  readonly assetsHeading: string;
  readonly assetsEmpty: string;
  readonly statusQueued: string;
  readonly statusRunning: string;
  readonly statusPaused: string;
  readonly statusCompleted: string;
  readonly statusFailed: string;
  readonly statusCancelled: string;
  readonly loadingLabel: string;
  readonly projectMissingTitle: string;
  readonly projectMissingBody: string;
}

const EN_COPY: CreationCopy = {
  heading: "Creation Chat",
  lead: "Draft a storyboard with streamed progress updates, approve the plan, then open Studio.",
  backToProject: "Back to project",
  openInStudio: "Open in Studio",
  promptLabel: "Describe your edit",
  promptPlaceholder: "e.g. Create a 30-second product launch cut with crisp Arabic captions",
  promptRequired: "Enter a prompt before submitting.",
  sendPrompt: "Run Creation Chat",
  sending: "Starting…",
  unavailableTitle: "Creation Chat unavailable",
  unavailableBody:
    "Creation Chat API is not currently enabled on this server. You can open Studio directly to edit locally.",
  insufficientCreditsTitle: "Insufficient credits",
  insufficientCreditsBody:
    "You do not have enough credits to run this job. Review plans to top up before retrying.",
  viewPlans: "View plans",
  conflictNotice: "A matching Creation Chat job is already running. Pause or cancel it first.",
  errorNotice: "Could not complete this Creation Chat request. Try again shortly.",
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel",
  retry: "Retry",
  steerLabel: "Steer instruction",
  steerPlaceholder: "Add a quick direction change…",
  steerSend: "Steer",
  eventsHeading: "Live progress",
  eventsEmpty: "Progress updates appear here as the job streams.",
  storyboardHeading: "Storyboard",
  approveStoryboard: "Approve & open Studio",
  requestRevision: "Request revision",
  revisionRequested: "Revision requested for the storyboard.",
  storyboardApproved: "Storyboard approved — ready to open in Studio.",
  assetsHeading: "Project assets",
  assetsEmpty: "No project assets uploaded yet.",
  statusQueued: "Queued",
  statusRunning: "Running",
  statusPaused: "Paused",
  statusCompleted: "Completed",
  statusFailed: "Failed",
  statusCancelled: "Cancelled",
  loadingLabel: "Loading Creation Chat…",
  projectMissingTitle: "Project not found",
  projectMissingBody: "This project does not exist or belongs to another account.",
};

const AR_COPY: CreationCopy = {
  heading: "محادثة الإنشاء",
  lead: "أنشئ قصة مصورة مع متابعة البث المباشر، اعتمد الخطة، ثم افتح الاستوديو.",
  backToProject: "العودة للمشروع",
  openInStudio: "افتح في الاستوديو",
  promptLabel: "صف المونتاج المطلوب",
  promptPlaceholder: "مثال: أنشئ فيديو إطلاق مدته 30 ثانية مع ترجمة عربية واضحة",
  promptRequired: "أدخل وصفاً قبل الإرسال.",
  sendPrompt: "تشغيل محادثة الإنشاء",
  sending: "جارٍ البدء…",
  unavailableTitle: "محادثة الإنشاء غير متاحة",
  unavailableBody:
    "واجهة محادثة الإنشاء غير مفعّلة حالياً على هذا الخادم. يمكنك فتح الاستوديو مباشرةً للتحرير المحلي.",
  insufficientCreditsTitle: "رصيد غير كافٍ",
  insufficientCreditsBody:
    "لا يوجد رصيد كافٍ لتشغيل هذه المهمة. اطّلع على الخطط لشحن الرصيد قبل إعادة المحاولة.",
  viewPlans: "عرض الخطط",
  conflictNotice: "توجد مهمة مطابقة قيد التشغيل بالفعل. أوقفها مؤقتاً أو ألغها أولاً.",
  errorNotice: "تعذّر إتمام طلب محادثة الإنشاء. حاول مرة أخرى لاحقاً.",
  pause: "إيقاف مؤقت",
  resume: "استئناف",
  cancel: "إلغاء",
  retry: "إعادة المحاولة",
  steerLabel: "توجيه المهمة",
  steerPlaceholder: "أضف تعديلاً سريعاً على الاتجاه…",
  steerSend: "إرسال التوجيه",
  eventsHeading: "التقدم المباشر",
  eventsEmpty: "تظهر تحديثات التقدم هنا أثناء بث المهمة.",
  storyboardHeading: "القصة المصورة",
  approveStoryboard: "اعتماد وفتح الاستوديو",
  requestRevision: "طلب تعديل",
  revisionRequested: "تم إرسال طلب تعديل للقصة المصورة.",
  storyboardApproved: "تم اعتماد القصة المصورة — جاهزة للفتح في الاستوديو.",
  assetsHeading: "أصول المشروع",
  assetsEmpty: "لم تُرفع أصول لهذا المشروع بعد.",
  statusQueued: "في الانتظار",
  statusRunning: "قيد التشغيل",
  statusPaused: "متوقف مؤقتاً",
  statusCompleted: "مكتمل",
  statusFailed: "فشل",
  statusCancelled: "ملغى",
  loadingLabel: "جارٍ تحميل محادثة الإنشاء…",
  projectMissingTitle: "المشروع غير موجود",
  projectMissingBody: "هذا المشروع غير موجود أو يتبع لحساب آخر.",
};

export function getCreationCopy(locale: Locale): CreationCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}
