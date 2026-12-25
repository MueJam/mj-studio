import type {
  CapabilityBlockingReason,
  CapabilityWarningCode,
} from "@muejam/media-engine/capabilities";
import type { Locale } from "../../../lib/locale";

export type StudioSourceKey = "seed" | "opfs" | "cloud";

export interface StudioCopy {
  readonly navLabel: string;
  readonly backToSite: string;
  readonly backToProjects: string;
  readonly openStudio: string;
  readonly loadingProject: string;
  readonly notFoundTitle: string;
  readonly localNotFoundBody: string;
  readonly cloudNotFoundBody: string;
  readonly signInTitle: string;
  readonly signInBody: string;
  readonly signInAction: string;
  readonly forbiddenTitle: string;
  readonly forbiddenBody: string;
  readonly corruptTitle: string;
  readonly corruptBody: string;
  readonly offlineTitle: string;
  readonly offlineBody: string;
  readonly retryAction: string;
  readonly capBlockedTitle: string;
  readonly capBlockedBody: string;
  readonly capBannerTitle: string;
  readonly capBannerBody: string;
  readonly capStatusLabel: string;
  readonly capSupported: string;
  readonly capUnavailable: string;
  readonly capIsolationActive: string;
  readonly capIsolationInactive: string;
  readonly spikeHeading: string;
  readonly spikeLead: string;
  readonly playheadLabel: string;
  readonly clipDurationLabel: string;
  readonly clipStartLabel: string;
  readonly clipEndLabel: string;
  readonly selectedClipLabel: string;
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly trimStartEarlier: string;
  readonly trimStartLater: string;
  readonly trimEndEarlier: string;
  readonly trimEndLater: string;
  readonly inspectorOpen: string;
  readonly inspectorTitle: string;
  readonly inspectorClose: string;
  readonly resetSpike: string;
  readonly sourceLabel: string;
  readonly sourceNames: Record<StudioSourceKey, string>;
  readonly clipLabels: Readonly<Record<string, string>>;
  readonly blockingReasons: Record<CapabilityBlockingReason, string>;
  readonly warningCodes: Record<CapabilityWarningCode, string>;
}

const EN_COPY: StudioCopy = {
  navLabel: "Studio navigation",
  backToSite: "Back to site",
  backToProjects: "Projects",
  openStudio: "Open Studio",
  loadingProject: "Opening project…",
  notFoundTitle: "Project not found",
  localNotFoundBody: "This local project does not exist on this device or browser storage.",
  cloudNotFoundBody: "This project could not be found in your account.",
  signInTitle: "Sign in to open this project",
  signInBody: "Your session is missing or expired. Sign in to load this cloud project safely.",
  signInAction: "Sign in",
  forbiddenTitle: "Permission denied",
  forbiddenBody: "You do not have permission to open this project.",
  corruptTitle: "Project data could not be read",
  corruptBody: "The saved project payload is damaged or unsupported.",
  offlineTitle: "Could not reach Studio API",
  offlineBody: "Check your connection and retry opening this project.",
  retryAction: "Retry",
  capBlockedTitle: "Isolated playback required",
  capBlockedBody: "This document needs cross-origin isolation for real-time audio and editing.",
  capBannerTitle: "Limited browser media acceleration",
  capBannerBody:
    "Timeline touch controls work here, while hardware preview or export requires WebGPU and WebCodecs.",
  capStatusLabel: "Device capabilities",
  capSupported: "Available",
  capUnavailable: "Unavailable",
  capIsolationActive: "Cross-origin isolation: Active",
  capIsolationInactive: "Cross-origin isolation: Inactive",
  spikeHeading: "Cutting room touch check",
  spikeLead: "Select clips, scrub the playhead, trim edges, zoom, and inspect on any screen.",
  playheadLabel: "Playhead",
  clipDurationLabel: "Clip duration",
  clipStartLabel: "Clip start",
  clipEndLabel: "Clip end",
  selectedClipLabel: "Selected clip",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  trimStartEarlier: "Extend start earlier",
  trimStartLater: "Trim start later",
  trimEndEarlier: "Shorten end",
  trimEndLater: "Extend end",
  inspectorOpen: "Inspector",
  inspectorTitle: "Clip inspector",
  inspectorClose: "Close inspector",
  resetSpike: "Reset clip",
  sourceLabel: "Source",
  sourceNames: {
    seed: "Demo",
    opfs: "Local device",
    cloud: "Cloud",
  },
  clipLabels: {
    "clip-a": "A-Roll Intro",
    "clip-b": "Cutaway B",
    "clip-c": "Outro Card",
  },
  blockingReasons: {
    WEBGPU_UNSUPPORTED: "WebGPU graphics acceleration is unavailable in this browser.",
    OFFSCREEN_CANVAS_UNSUPPORTED: "OffscreenCanvas worker rendering is unavailable.",
    VIDEO_FRAME_UNSUPPORTED: "WebCodecs VideoFrame decoding is unavailable.",
    H264_DECODE_UNSUPPORTED: "Hardware H.264 decoding is unavailable.",
    AUDIO_WORKLET_UNSUPPORTED: "AudioWorklet real-time audio processing is unavailable.",
  },
  warningCodes: {
    SOFTWARE_WEBGPU_ADAPTER: "Running on a software WebGPU adapter; preview may be slower.",
    UNSUPPORTED_H264_FALLBACK_WEBM: "H.264 encoding is unavailable; exports will use WebM.",
    NO_LOCAL_EXPORT_PIPELINE: "Local hardware export is unavailable in this browser.",
    NO_LOCAL_AUDIO_DECODER: "Local WebCodecs audio decode is unavailable.",
    NON_ISOLATED_MESSAGE_PORT: "Cross-origin isolation is inactive; audio uses fallback mode.",
    OPFS_UNAVAILABLE: "Origin Private File System is unavailable; projects stay in memory.",
    LOW_OPFS_QUOTA_LRU: "Local browser storage quota is low; older cached proxies may be pruned.",
  },
};

const AR_COPY: StudioCopy = {
  navLabel: "التنقل في الاستوديو",
  backToSite: "العودة إلى الموقع",
  backToProjects: "المشاريع",
  openStudio: "فتح الاستوديو",
  loadingProject: "جاري فتح المشروع…",
  notFoundTitle: "المشروع غير موجود",
  localNotFoundBody: "هذا المشروع المحلي غير موجود على هذا الجهاز أو في تخزين المتصفح.",
  cloudNotFoundBody: "تعذر العثور على هذا المشروع في حسابك.",
  signInTitle: "سجّل الدخول لفتح المشروع",
  signInBody: "انتهت جلستك أو لم تسجّل الدخول بعد. سجّل الدخول لفتح هذا المشروع السحابي.",
  signInAction: "تسجيل الدخول",
  forbiddenTitle: "تم رفض الوصول",
  forbiddenBody: "ليست لديك صلاحية لفتح هذا المشروع.",
  corruptTitle: "تعذر قراءة بيانات المشروع",
  corruptBody: "بيانات المشروع المحفوظة تالفة أو غير مدعومة.",
  offlineTitle: "تعذر الاتصال بخدمة الاستوديو",
  offlineBody: "تحقق من اتصالك بالإنترنت ثم أعد المحاولة.",
  retryAction: "إعادة المحاولة",
  capBlockedTitle: "العزل الأمني مطلوب للتشغيل",
  capBlockedBody: "تحتاج هذه الصفحة إلى عزل النطاق المتقاطع للصوت والتحرير الفوري.",
  capBannerTitle: "تسريع الوسائط محدود في هذا المتصفح",
  capBannerBody:
    "تعمل أدوات اللمس والخط الزمني هنا، بينما تتطلب المعاينة والتصدير العتادي WebGPU وWebCodecs.",
  capStatusLabel: "قدرات الجهاز",
  capSupported: "متاح",
  capUnavailable: "غير متاح",
  capIsolationActive: "عزل النطاق المتقاطع: مفعّل",
  capIsolationInactive: "عزل النطاق المتقاطع: غير مفعّل",
  spikeHeading: "فحص التحكم باللمس",
  spikeLead: "اختر المقاطع وحرّك المؤشر وقصّ الحواف وكبّر الخط الزمني وافتح الفاحص على أي شاشة.",
  playheadLabel: "مؤشر التشغيل",
  clipDurationLabel: "مدة المقطع",
  clipStartLabel: "بداية المقطع",
  clipEndLabel: "نهاية المقطع",
  selectedClipLabel: "المقطع المحدد",
  zoomIn: "تكبير",
  zoomOut: "تصغير",
  trimStartEarlier: "تمديد البداية للخلف",
  trimStartLater: "تقليص البداية للأمام",
  trimEndEarlier: "تقصير النهاية",
  trimEndLater: "تمديد النهاية",
  inspectorOpen: "الفاحص",
  inspectorTitle: "فاحص المقطع",
  inspectorClose: "إغلاق الفاحص",
  resetSpike: "إعادة ضبط المقطع",
  sourceLabel: "المصدر",
  sourceNames: {
    seed: "تجريبي",
    opfs: "تخزين الجهاز",
    cloud: "سحابي",
  },
  clipLabels: {
    "clip-a": "مقدمة رئيسية",
    "clip-b": "لقطة بديلة",
    "clip-c": "بطاقة الختام",
  },
  blockingReasons: {
    WEBGPU_UNSUPPORTED: "تسريع الرسومات WebGPU غير متاح في هذا المتصفح.",
    OFFSCREEN_CANVAS_UNSUPPORTED: "الرسم عبر OffscreenCanvas غير متاح.",
    VIDEO_FRAME_UNSUPPORTED: "فك ترميز الفيديو WebCodecs VideoFrame غير متاح.",
    H264_DECODE_UNSUPPORTED: "فك ترميز H.264 غير متاح.",
    AUDIO_WORKLET_UNSUPPORTED: "معالجة الصوت الفورية AudioWorklet غير متاحة.",
  },
  warningCodes: {
    SOFTWARE_WEBGPU_ADAPTER: "يعمل المتصفح بمحوّل WebGPU برمجي؛ قد تكون المعاينة أبطأ.",
    UNSUPPORTED_H264_FALLBACK_WEBM: "ترميز H.264 غير متاح؛ سيستخدم التصدير صيغة WebM.",
    NO_LOCAL_EXPORT_PIPELINE: "التصدير العتادي المحلي غير متاح في هذا المتصفح.",
    NO_LOCAL_AUDIO_DECODER: "فك ترميز الصوت المحلي WebCodecs غير متاح.",
    NON_ISOLATED_MESSAGE_PORT: "العزل الأمني غير مفعّل؛ يعمل الصوت بالوضع البديل.",
    OPFS_UNAVAILABLE: "التخزين الخاص بالمتصفح OPFS غير متاح؛ تبقى المشاريع في الذاكرة.",
    LOW_OPFS_QUOTA_LRU: "مساحة التخزين المحلية منخفضة؛ قد تُحذف النسخ المؤقتة الأقدم.",
  },
};

export function getStudioCopy(locale: Locale): StudioCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}

export function resolveClipLabel(copy: StudioCopy, id: string, fallback: string): string {
  return copy.clipLabels[id] ?? fallback;
}
