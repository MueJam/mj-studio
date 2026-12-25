import type { Locale } from "../../lib/locale";

export interface YoutubeCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly connect: string;
  readonly connecting: string;
  readonly disconnect: string;
  readonly confirmDisconnectTitle: string;
  readonly confirmDisconnectBody: string;
  readonly cancel: string;
  readonly connectedBadge: string;
  readonly disconnectedBadge: string;
  readonly connectedSuccess: string;
  readonly disconnectedSuccess: string;
  readonly channelsTitle: string;
  readonly noChannelsTitle: string;
  readonly noChannelsBody: string;
  readonly jobsTitle: string;
  readonly jobsCaption: string;
  readonly noJobs: string;
  readonly colTitle: string;
  readonly colChannel: string;
  readonly colPrivacy: string;
  readonly colStatus: string;
  readonly colDetails: string;
  readonly unavailableTitle: string;
  readonly unavailableBody: string;
  readonly loadError: string;
  readonly actionError: string;
  readonly unsafeRedirectError: string;
  readonly retry: string;
  readonly watchVideo: string;
  readonly oauthErrors: Readonly<Record<string, string>>;
  readonly oauthErrorFallback: string;
  readonly statusLabels: Readonly<Record<string, string>>;
  readonly privacyLabels: Readonly<Record<string, string>>;
}

const EN: YoutubeCopy = {
  title: "YouTube Manager",
  subtitle: "Connect channels and track resumable video upload jobs without exposing tokens.",
  connect: "Connect YouTube channel",
  connecting: "Redirecting…",
  disconnect: "Disconnect",
  confirmDisconnectTitle: "Disconnect this YouTube channel?",
  confirmDisconnectBody: "Future uploads to this channel will stop until you reconnect it.",
  cancel: "Cancel",
  connectedBadge: "Connected",
  disconnectedBadge: "Inactive",
  connectedSuccess: "YouTube channel connected.",
  disconnectedSuccess: "YouTube channel disconnected.",
  channelsTitle: "Connected channels",
  noChannelsTitle: "No connected channels",
  noChannelsBody: "Connect a YouTube channel via Google OAuth to publish videos directly.",
  jobsTitle: "Upload jobs",
  jobsCaption: "Resumable upload queue and statuses",
  noJobs: "No YouTube upload jobs yet.",
  colTitle: "Video",
  colChannel: "Channel",
  colPrivacy: "Visibility",
  colStatus: "Status",
  colDetails: "Details",
  unavailableTitle: "YouTube Manager is unavailable on this backend",
  unavailableBody: "This server does not expose the YouTube API right now. Try again later.",
  loadError: "Could not load YouTube channels or jobs.",
  actionError: "Action failed. Please try again.",
  unsafeRedirectError: "Blocked an unsafe OAuth redirect URL.",
  retry: "Retry",
  watchVideo: "Watch",
  oauthErrors: {
    access_denied: "Google authorization was cancelled.",
    invalid_state: "Authorization session expired. Please try connecting again.",
    oauth_failed: "Could not complete Google authorization.",
  },
  oauthErrorFallback: "Could not connect YouTube channel. Please retry.",
  statusLabels: {
    pending: "Pending",
    uploading: "Uploading",
    processing: "Processing",
    published: "Published",
    completed: "Completed",
    failed: "Failed",
  },
  privacyLabels: {
    private: "Private",
    unlisted: "Unlisted",
    public: "Public",
  },
};

const AR: YoutubeCopy = {
  title: "إدارة يوتيوب",
  subtitle: "اربط قنواتك وتابع حالة مهام الرفع المستأنفة بأمان ودون كشف الرموز.",
  connect: "ربط قناة يوتيوب",
  connecting: "جارٍ التحويل…",
  disconnect: "فصل القناة",
  confirmDisconnectTitle: "هل تريد فصل قناة يوتيوب هذه؟",
  confirmDisconnectBody: "ستتوقف عمليات الرفع إلى هذه القناة حتى تعيد ربطها.",
  cancel: "إلغاء",
  connectedBadge: "متصلة",
  disconnectedBadge: "غير نشطة",
  connectedSuccess: "تم ربط قناة يوتيوب بنجاح.",
  disconnectedSuccess: "تم فصل قناة يوتيوب.",
  channelsTitle: "القنوات المرتبطة",
  noChannelsTitle: "لا توجد قنوات مرتبطة",
  noChannelsBody: "اربط قناة يوتيوب عبر تفويض Google لنشر فيديوهاتك مباشرةً.",
  jobsTitle: "مهام الرفع",
  jobsCaption: "قائمة الرفع المستأنف وحالة كل مهمة",
  noJobs: "لا توجد مهام رفع إلى يوتيوب بعد.",
  colTitle: "الفيديو",
  colChannel: "القناة",
  colPrivacy: "الخصوصية",
  colStatus: "الحالة",
  colDetails: "التفاصيل",
  unavailableTitle: "خدمة يوتيوب غير متاحة على هذا الخادم",
  unavailableBody: "لا يعرض هذا الخادم واجهة يوتيوب حالياً. حاول لاحقاً.",
  loadError: "تعذّر تحميل قنوات يوتيوب أو مهام الرفع.",
  actionError: "تعذّر تنفيذ الإجراء. حاول مجدداً.",
  unsafeRedirectError: "تم حظر رابط تفويض غير آمن.",
  retry: "إعادة المحاولة",
  watchVideo: "مشاهدة",
  oauthErrors: {
    access_denied: "تم إلغاء التفويض من Google.",
    invalid_state: "انتهت صلاحية جلسة التفويض. حاول الربط مجدداً.",
    oauth_failed: "تعذّر إكمال التفويض عبر Google.",
  },
  oauthErrorFallback: "تعذّر ربط قناة يوتيوب. يرجى المحاولة مجدداً.",
  statusLabels: {
    pending: "قيد الانتظار",
    uploading: "جارٍ الرفع",
    processing: "جارٍ المعالجة",
    published: "منشور",
    completed: "مكتمل",
    failed: "فشل",
  },
  privacyLabels: {
    private: "خاص",
    unlisted: "غير مدرج",
    public: "عام",
  },
};

export function getYoutubeCopy(locale: Locale): YoutubeCopy {
  return locale === "ar" ? AR : EN;
}
