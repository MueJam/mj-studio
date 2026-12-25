import type { Locale } from "../../lib/locale";

export interface ConsentCopy {
  readonly bannerLabel: string;
  readonly bannerTitle: string;
  readonly bannerBody: string;
  readonly acceptLabel: string;
  readonly declineLabel: string;
  readonly preferencesLabel: string;
  readonly dialogTitle: string;
  readonly dialogDescription: string;
  readonly closeLabel: string;
  readonly switchLabel: string;
  readonly switchDescription: string;
  readonly statusOn: string;
  readonly statusOff: string;
  readonly gpcNotice: string;
  readonly neverCollectedTitle: string;
  readonly neverCollectedItems: readonly string[];
  readonly saveLabel: string;
  readonly cancelLabel: string;
}

const EN_CONSENT: ConsentCopy = {
  bannerLabel: "Analytics consent",
  bannerTitle: "Optional product analytics",
  bannerBody:
    "Allow first-party usage metrics to help improve Muejam Studio? Off until you opt in. No ads, no session replay, and no footage, voice, or form inputs.",
  acceptLabel: "Accept analytics",
  declineLabel: "Decline",
  preferencesLabel: "Preferences",
  dialogTitle: "Analytics preferences",
  dialogDescription:
    "Choose whether to share optional, first-party product analytics sent through our own server.",
  closeLabel: "Close preferences",
  switchLabel: "Product analytics",
  switchDescription: "Records basic interaction events only after you opt in.",
  statusOn: "Enabled",
  statusOff: "Off",
  gpcNotice:
    "Global Privacy Control is active in your browser, so analytics stays off unless you explicitly enable it here.",
  neverCollectedTitle: "Never collected",
  neverCollectedItems: [
    "Video footage, audio tracks, or voice recordings",
    "Form inputs, passwords, emails, or tokens",
    "Session replay recordings or third-party ad profiles",
  ],
  saveLabel: "Save choice",
  cancelLabel: "Cancel",
};

const AR_CONSENT: ConsentCopy = {
  bannerLabel: "إعدادات التحليلات",
  bannerTitle: "تحليلات استخدام اختيارية",
  bannerBody:
    "هل تسمح بجمع مؤشرات استخدام اختيارية عبر خادمنا لتحسين استوديو معجم؟ تظل متوقفة حتى توافق صراحةً. بدون إعلانات أو تسجيل جلسات أو ملفات فيديو أو صوت أو نصوص.",
  acceptLabel: "قبول التحليلات",
  declineLabel: "رفض",
  preferencesLabel: "التفضيلات",
  dialogTitle: "تفضيلات التحليلات",
  dialogDescription: "اختر ما إذا كنت تريد مشاركة مؤشرات استخدام اختيارية تُرسل مباشرة عبر خادمنا.",
  closeLabel: "إغلاق التفضيلات",
  switchLabel: "تحليلات المنتج",
  switchDescription: "تسجّل أحداث التفاعل الأساسية فقط بعد موافقتك الصريحة.",
  statusOn: "مفعّلة",
  statusOff: "متوقفة",
  gpcNotice:
    "ميزة Global Privacy Control مفعّلة في متصفحك، لذلك تبقى التحليلات متوقفة ما لم تفعّلها بنفسك من هنا.",
  neverCollectedTitle: "لا نجمع أبداً",
  neverCollectedItems: [
    "ملفات الفيديو أو الصوت أو التسجيلات الصوتية",
    "مدخلات النماذج أو كلمات المرور أو البريد الإلكتروني أو الرموز",
    "تسجيلات الجلسات أو ملفات الإعلانات من أطراف ثالثة",
  ],
  saveLabel: "حفظ الاختيار",
  cancelLabel: "إلغاء",
};

export function getConsentCopy(locale: Locale): ConsentCopy {
  return locale === "ar" ? AR_CONSENT : EN_CONSENT;
}
