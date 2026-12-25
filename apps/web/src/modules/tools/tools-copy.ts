import type { ToolCategory } from "@muejam/sdk";
import type { Locale } from "../../lib/locale";

export type ToolJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface ToolsCopy {
  readonly hubHeading: string;
  readonly hubLead: string;
  readonly hubBetaNoticeTitle: string;
  readonly hubBetaNoticeBody: string;
  readonly searchLabel: string;
  readonly searchPlaceholder: string;
  readonly categoriesLabel: string;
  readonly categoryAll: string;
  readonly categoryLabels: Readonly<Record<ToolCategory, string>>;
  readonly statusLabels: Readonly<Record<ToolJobStatus, string>>;
  readonly liveBadge: string;
  readonly betaBadge: string;
  readonly freeBadge: string;
  readonly creditsUnit: string;
  readonly launchTool: string;
  readonly openStudio: string;
  readonly studioCardBody: string;
  readonly noMatchesTitle: string;
  readonly noMatchesBody: string;
  readonly clearSearch: string;
  readonly backToTools: string;
  readonly estimateAction: string;
  readonly estimating: string;
  readonly runAction: string;
  readonly running: string;
  readonly cancelAction: string;
  readonly cancelledNotice: string;
  readonly retryAction: string;
  readonly unavailableTitle: string;
  readonly unavailableBody: string;
  readonly insufficientCreditsTitle: string;
  readonly insufficientCreditsBody: string;
  readonly viewPlans: string;
  readonly executionFailedNotice: string;
  readonly invalidInputNotice: string;
  readonly genericErrorNotice: string;
  readonly jobSucceededNotice: string;
  readonly historyHeading: string;
  readonly historyLead: string;
  readonly historyEmptyTitle: string;
  readonly historyEmptyBody: string;
  readonly loadingLabel: string;
  readonly downloadAction: string;
  readonly attachProjectLabel: string;
  readonly attachProjectPlaceholder: string;
  readonly attachUuidLabel: string;
  readonly attachUuidPlaceholder: string;
  readonly attachAction: string;
  readonly attachedNotice: string;
  readonly openProjectInStudio: string;
  readonly invalidProjectIdNotice: string;
  readonly requiredFieldError: string;
  readonly invalidNumberError: string;
  readonly filePickerLabel: string;
  readonly fileMetadataHonestyNote: string;
  readonly fileRejectedError: string;
  readonly stockHeading: string;
  readonly stockQueryLabel: string;
  readonly stockQueryPlaceholder: string;
  readonly stockKindLabel: string;
  readonly stockSearchAction: string;
  readonly stockEmpty: string;
  readonly stockOpenSource: string;
  readonly stockPrevPage: string;
  readonly stockNextPage: string;
  readonly stockInvalidQuery: string;
}

const EN_COPY: ToolsCopy = {
  hubHeading: "AI Tools Hub",
  hubLead:
    "Launch the live timeline editor or preview Beta creative tools wired to your workspace.",
  hubBetaNoticeTitle: "Truth-first availability",
  hubBetaNoticeBody:
    "Video Studio runs locally in desktop Chrome or Edge today (Live). The other 10 cloud tools are marked Beta and require server AI routes to be enabled before running jobs.",
  searchLabel: "Search tools",
  searchPlaceholder: "Search by name or workflow…",
  categoriesLabel: "Tool categories",
  categoryAll: "All",
  categoryLabels: {
    editor: "Editor",
    writing: "Writing",
    audio: "Audio",
    visual: "Visual",
    automation: "Automation",
  },
  statusLabels: {
    queued: "Queued",
    running: "Running",
    succeeded: "Succeeded",
    failed: "Failed",
  },
  liveBadge: "Live",
  betaBadge: "Beta",
  freeBadge: "Free",
  creditsUnit: "cr",
  launchTool: "Open tool",
  openStudio: "Open in Studio",
  studioCardBody:
    "Launch the isolated WebGPU/WebCodecs timeline editor directly with COOP/COEP protection.",
  noMatchesTitle: "No matching tools",
  noMatchesBody: "Try another keyword or switch category filters.",
  clearSearch: "Clear search",
  backToTools: "Back to AI Tools",
  estimateAction: "Estimate credits",
  estimating: "Estimating…",
  runAction: "Run tool",
  running: "Running…",
  cancelAction: "Cancel",
  cancelledNotice:
    "Request cancelled locally. If the server already began running, its status will update in Job History once finished.",
  retryAction: "Retry",
  unavailableTitle: "Tool API unavailable",
  unavailableBody:
    "Cloud tool endpoints are not currently enabled on this server. No mock outputs are generated.",
  insufficientCreditsTitle: "Insufficient credits",
  insufficientCreditsBody:
    "Your balance does not cover this run. Review plans to top up before retrying.",
  viewPlans: "View plans",
  executionFailedNotice:
    "The tool job failed and any credit hold was released. You can retry below.",
  invalidInputNotice: "Check the highlighted fields and try again.",
  genericErrorNotice: "Could not complete the request. Please try again.",
  jobSucceededNotice: "Tool job finished.",
  historyHeading: "Job history & project handoff",
  historyLead: "Preview outputs, download results, retry failures, or attach any job to a project.",
  historyEmptyTitle: "No jobs yet",
  historyEmptyBody: "Run this tool above to see outputs and attach them to a project.",
  loadingLabel: "Loading tool workspace…",
  downloadAction: "Download JSON",
  attachProjectLabel: "Project",
  attachProjectPlaceholder: "Select a project",
  attachUuidLabel: "Project UUID",
  attachUuidPlaceholder: "Paste a project UUID",
  attachAction: "Add to project",
  attachedNotice: "Attached result to project.",
  openProjectInStudio: "Open project in Studio",
  invalidProjectIdNotice: "Enter a valid project UUID.",
  requiredFieldError: "This field is required.",
  invalidNumberError: "Enter a valid number between 1 and 600.",
  filePickerLabel: "Optional local media reference",
  fileMetadataHonestyNote:
    "Beta preview: only file metadata (name, type, size) is referenced here. Local audio/video bytes are not uploaded.",
  fileRejectedError: "Select an allowed audio or video file up to 250 MiB.",
  stockHeading: "Licensed stock & SFX search",
  stockQueryLabel: "Stock search query",
  stockQueryPlaceholder: "whoosh, ambience, skyline",
  stockKindLabel: "Media type",
  stockSearchAction: "Search stock",
  stockEmpty: "No matching licensed items returned.",
  stockOpenSource: "Open source link",
  stockPrevPage: "Previous",
  stockNextPage: "Next",
  stockInvalidQuery: "Enter plain keywords without URLs (max 100 chars).",
};

const AR_COPY: ToolsCopy = {
  hubHeading: "مركز أدوات الذكاء",
  hubLead: "افتح محرر الخط الزمني الحي أو استكشف الأدوات التجريبية المتصلة بمساحة عملك.",
  hubBetaNoticeTitle: "وضوح التوافر",
  hubBetaNoticeBody:
    "يعمل استوديو الفيديو محلياً على متصفح Chrome أو Edge المكتبي (متاح الآن). بقية الأدوات العشر تجريبية (Beta) وتتطلب تفعيل واجهات الخادم قبل تشغيل المهام.",
  searchLabel: "ابحث في الأدوات",
  searchPlaceholder: "ابحث بالاسم أو نوع المهمة…",
  categoriesLabel: "تصنيف الأدوات",
  categoryAll: "الكل",
  categoryLabels: {
    editor: "المحرر",
    writing: "الكتابة",
    audio: "الصوت",
    visual: "البصريات",
    automation: "الأتمتة",
  },
  statusLabels: {
    queued: "في الانتظار",
    running: "قيد التشغيل",
    succeeded: "مكتمل",
    failed: "فشل",
  },
  liveBadge: "متاح",
  betaBadge: "تجريبي",
  freeBadge: "مجاني",
  creditsUnit: "رصيد",
  launchTool: "فتح الأداة",
  openStudio: "افتح في الاستوديو",
  studioCardBody: "افتح محرر الفيديو المعزول بتقنية WebGPU/WebCodecs وحماية COOP/COEP.",
  noMatchesTitle: "لا توجد أدوات مطابقة",
  noMatchesBody: "جرّب كلمة بحث مختلفة أو بدّل التصنيف.",
  clearSearch: "مسح البحث",
  backToTools: "العودة للأدوات",
  estimateAction: "تقدير الرصيد",
  estimating: "جارٍ التقدير…",
  runAction: "تشغيل الأداة",
  running: "جارٍ التنفيذ…",
  cancelAction: "إلغاء",
  cancelledNotice:
    "تم إلغاء الطلب محلياً. إذا كان الخادم قد بدأ التنفيذ فستتحدث الحالة في سجل المهام عند الانتهاء.",
  retryAction: "إعادة المحاولة",
  unavailableTitle: "واجهة الأداة غير متاحة",
  unavailableBody:
    "واجهات الأدوات السحابية غير مفعّلة حالياً على هذا الخادم. لا تُعرض أي نتائج وهمية.",
  insufficientCreditsTitle: "رصيد غير كافٍ",
  insufficientCreditsBody: "رصيدك لا يكفي لتشغيل هذه المهمة. اطّلع على الخطط لشحن الرصيد.",
  viewPlans: "عرض الخطط",
  executionFailedNotice: "فشلت المهمة وتم تحرير الحجز المالي. يمكنك إعادة المحاولة أدناه.",
  invalidInputNotice: "تحقق من الحقول المحددة وحاول مجدداً.",
  genericErrorNotice: "تعذّر إتمام الطلب. حاول مرة أخرى.",
  jobSucceededNotice: "اكتملت المهمة بنجاح.",
  historyHeading: "سجل المهام والإضافة للمشروع",
  historyLead: "عاين النتائج، حمّل الملف، أعد المحاولة، أو اربط النتيجة بمشروعك.",
  historyEmptyTitle: "لا توجد مهام بعد",
  historyEmptyBody: "شغّل الأداة أعلاه لعرض المخرجات وربطها بمشروع.",
  loadingLabel: "جارٍ تحميل مساحة الأداة…",
  downloadAction: "تنزيل JSON",
  attachProjectLabel: "المشروع",
  attachProjectPlaceholder: "اختر مشروعاً",
  attachUuidLabel: "معرّف المشروع (UUID)",
  attachUuidPlaceholder: "الصق معرّف المشروع",
  attachAction: "إضافة للمشروع",
  attachedNotice: "تم ربط النتيجة بالمشروع.",
  openProjectInStudio: "فتح المشروع في الاستوديو",
  invalidProjectIdNotice: "أدخل معرّف مشروع UUID صالحاً.",
  requiredFieldError: "هذا الحقل مطلوب.",
  invalidNumberError: "أدخل رقماً صالحاً بين 1 و600.",
  filePickerLabel: "مرجع ملف وسائط محلي (اختياري)",
  fileMetadataHonestyNote:
    "معاينة تجريبية: يُرسل وصف الملف فقط (الاسم والنوع والحجم). لا تُرفع بايتات الملف المحلي.",
  fileRejectedError: "اختر ملف صوت أو فيديو مسموحاً به بحد أقصى 250 ميجابايت.",
  stockHeading: "بحث المكتبة والمؤثرات المرخصة",
  stockQueryLabel: "كلمات البحث",
  stockQueryPlaceholder: "مؤثر صوتي، خلفية، أفق",
  stockKindLabel: "نوع الوسائط",
  stockSearchAction: "بحث",
  stockEmpty: "لا توجد عناصر مرخصة مطابقة.",
  stockOpenSource: "فتح رابط المصدر",
  stockPrevPage: "السابق",
  stockNextPage: "التالي",
  stockInvalidQuery: "أدخل كلمات واضحة بدون روابط (بحد أقصى 100 حرف).",
};

export function getToolsCopy(locale: Locale): ToolsCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}

export function formatCredits(amount: number, locale: Locale, copy: ToolsCopy): string {
  if (amount <= 0) return copy.freeBadge;
  const formatted = new Intl.NumberFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US").format(
    amount,
  );
  return `${formatted} ${copy.creditsUnit}`;
}

export function formatToolDate(epochMs: number, locale: Locale): string {
  if (!Number.isFinite(epochMs)) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(epochMs));
}
