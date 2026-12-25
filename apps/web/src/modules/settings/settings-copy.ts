import type { Locale } from "../../lib/locale";

export interface SettingsCopy {
  readonly subnavLabel: string;
  readonly tabProfile: string;
  readonly tabSecurity: string;
  readonly tabBilling: string;
  readonly profileTitle: string;
  readonly profileSubtitle: string;
  readonly emailLabel: string;
  readonly displayNameLabel: string;
  readonly displayNameInvalid: string;
  readonly phoneLabel: string;
  readonly phoneUnavailable: string;
  readonly saveProfile: string;
  readonly saving: string;
  readonly profileSaved: string;
  readonly avatarLabel: string;
  readonly avatarHint: string;
  readonly uploadAvatar: string;
  readonly uploadingAvatar: string;
  readonly avatarUploaded: string;
  readonly avatarInvalidType: string;
  readonly avatarTooLarge: string;
  readonly securityTitle: string;
  readonly securitySubtitle: string;
  readonly passwordTitle: string;
  readonly currentPasswordLabel: string;
  readonly newPasswordLabel: string;
  readonly confirmPasswordLabel: string;
  readonly changePasswordBtn: string;
  readonly passwordTooShort: string;
  readonly passwordMismatch: string;
  readonly passwordChanged: string;
  readonly passwordInvalidCurrent: string;
  readonly mfaTitle: string;
  readonly mfaEnabledBadge: string;
  readonly mfaDisabledBadge: string;
  readonly mfaEnrollBtn: string;
  readonly mfaSecretLabel: string;
  readonly mfaUriLabel: string;
  readonly mfaCopySecret: string;
  readonly mfaCopyUri: string;
  readonly mfaCopied: string;
  readonly mfaCodeLabel: string;
  readonly mfaVerifyBtn: string;
  readonly mfaInvalidCode: string;
  readonly mfaVerified: string;
  readonly mfaDisableBtn: string;
  readonly mfaDisableUnavailable: string;
  readonly mfaUnavailable: string;
  readonly sessionsTitle: string;
  readonly currentSessionNote: string;
  readonly sessionsRevokeUnavailable: string;
  readonly signOutBtn: string;
  readonly signOutBusy: string;
  readonly signOutError: string;
  readonly billingTitle: string;
  readonly billingSubtitle: string;
  readonly planLabel: string;
  readonly usageLabel: string;
  readonly walletLabel: string;
  readonly paymentsTitle: string;
  readonly paymentsCaption: string;
  readonly noPayments: string;
  readonly ledgerTitle: string;
  readonly ledgerCaption: string;
  readonly noLedger: string;
  readonly colCredits: string;
  readonly colProvider: string;
  readonly loadError: string;
  readonly retry: string;
  readonly upgradeCta: string;
  readonly colDate: string;
  readonly colAmount: string;
  readonly colStatus: string;
  readonly cardUnavailable: string;
  readonly genericError: string;
  readonly profileUnavailable: string;
}

const EN: SettingsCopy = {
  subnavLabel: "Settings sections",
  tabProfile: "Profile",
  tabSecurity: "Security & MFA",
  tabBilling: "Billing & Usage",
  profileTitle: "Profile",
  profileSubtitle: "Manage your display name and profile avatar.",
  emailLabel: "Email address",
  displayNameLabel: "Display name",
  displayNameInvalid: "Enter a display name (1–120 characters).",
  phoneLabel: "Phone number",
  phoneUnavailable: "Phone updates are not available in this build.",
  saveProfile: "Save profile",
  saving: "Saving…",
  profileSaved: "Profile updated.",
  avatarLabel: "Profile avatar (PNG or WebP)",
  avatarHint: "Max 256 KiB. Server verifies real PNG/WebP file bytes.",
  uploadAvatar: "Upload avatar",
  uploadingAvatar: "Uploading…",
  avatarUploaded: "Avatar updated.",
  avatarInvalidType: "Only PNG or WebP images are accepted.",
  avatarTooLarge: "Image must be 256 KiB or smaller.",
  securityTitle: "Security & MFA",
  securitySubtitle: "Protect your account with a strong password and TOTP authenticator app.",
  passwordTitle: "Change password",
  currentPasswordLabel: "Current password",
  newPasswordLabel: "New password (min 10 characters)",
  confirmPasswordLabel: "Confirm new password",
  changePasswordBtn: "Update password",
  passwordTooShort: "New password must be at least 10 characters.",
  passwordMismatch: "New passwords do not match.",
  passwordChanged: "Password updated.",
  passwordInvalidCurrent: "Current password is incorrect.",
  mfaTitle: "Two-factor authentication (TOTP)",
  mfaEnabledBadge: "Enabled",
  mfaDisabledBadge: "Not enabled",
  mfaEnrollBtn: "Enable TOTP MFA",
  mfaSecretLabel: "Manual secret key (Base32)",
  mfaUriLabel: "Authenticator URI (otpauth)",
  mfaCopySecret: "Copy key",
  mfaCopyUri: "Copy URI",
  mfaCopied: "Copied.",
  mfaCodeLabel: "6-digit verification code",
  mfaVerifyBtn: "Verify & activate",
  mfaInvalidCode: "Enter a valid 6-digit code from your authenticator app.",
  mfaVerified: "Two-factor authentication enabled.",
  mfaDisableBtn: "Disable MFA",
  mfaDisableUnavailable:
    "Disabling MFA requires backend re-authentication and is unavailable in this build.",
  mfaUnavailable: "MFA enrollment is unavailable on this backend.",
  sessionsTitle: "Active session",
  currentSessionNote: "You are currently signed in on this browser.",
  sessionsRevokeUnavailable: "Listing and revoking other devices is unavailable in this build.",
  signOutBtn: "Sign out",
  signOutBusy: "Signing out…",
  signOutError: "Could not sign out. Please retry.",
  billingTitle: "Billing & Usage",
  billingSubtitle: "Read-only summary of your plan, quotas, wallet balance, and invoices.",
  planLabel: "Current plan",
  usageLabel: "Usage & quotas",
  walletLabel: "Shared wallet",
  paymentsTitle: "Invoices & payments",
  paymentsCaption: "Recent payment history",
  noPayments: "No payments recorded yet.",
  ledgerTitle: "Credit ledger",
  ledgerCaption: "Recent credit usage and top-up entries",
  noLedger: "No ledger entries yet.",
  colCredits: "Credits",
  colProvider: "Provider",
  loadError: "Could not load account details.",
  retry: "Retry",
  upgradeCta: "View plans & pricing",
  colDate: "Date",
  colAmount: "Amount",
  colStatus: "Status",
  cardUnavailable: "Unavailable on this backend.",
  genericError: "Request failed. Please try again.",
  profileUnavailable: "Profile updates are unavailable on this backend.",
};

const AR: SettingsCopy = {
  subnavLabel: "أقسام الإعدادات",
  tabProfile: "الملف الشخصي",
  tabSecurity: "الأمان والتحقق الثنائي",
  tabBilling: "الفوترة والاستخدام",
  profileTitle: "الملف الشخصي",
  profileSubtitle: "أدِر اسم العرض وصورتك الشخصية.",
  emailLabel: "البريد الإلكتروني",
  displayNameLabel: "اسم العرض",
  displayNameInvalid: "أدخل اسم عرض (من 1 إلى 120 حرفاً).",
  phoneLabel: "رقم الهاتف",
  phoneUnavailable: "تحديث رقم الهاتف غير متاح في هذا البناء.",
  saveProfile: "حفظ الملف",
  saving: "جارٍ الحفظ…",
  profileSaved: "تم تحديث الملف الشخصي.",
  avatarLabel: "الصورة الشخصية (PNG أو WebP)",
  avatarHint: "الحد الأقصى 256 كيلوبايت. يتحقق الخادم من نوع الملف الحقيقي.",
  uploadAvatar: "رفع الصورة",
  uploadingAvatar: "جارٍ الرفع…",
  avatarUploaded: "تم تحديث الصورة الشخصية.",
  avatarInvalidType: "يُقبل فقط PNG أو WebP.",
  avatarTooLarge: "يجب ألا يتجاوز حجم الصورة 256 كيلوبايت.",
  securityTitle: "الأمان والتحقق الثنائي",
  securitySubtitle: "احمِ حسابك بكلمة مرور قوية وتطبيق مصادقة TOTP.",
  passwordTitle: "تغيير كلمة المرور",
  currentPasswordLabel: "كلمة المرور الحالية",
  newPasswordLabel: "كلمة المرور الجديدة (10 أحرف على الأقل)",
  confirmPasswordLabel: "تأكيد كلمة المرور الجديدة",
  changePasswordBtn: "تحديث كلمة المرور",
  passwordTooShort: "يجب أن تكون كلمة المرور الجديدة 10 أحرف على الأقل.",
  passwordMismatch: "كلمتا المرور غير متطابقتين.",
  passwordChanged: "تم تحديث كلمة المرور.",
  passwordInvalidCurrent: "كلمة المرور الحالية غير صحيحة.",
  mfaTitle: "التحقق الثنائي (TOTP)",
  mfaEnabledBadge: "مفعّل",
  mfaDisabledBadge: "غير مفعّل",
  mfaEnrollBtn: "تفعيل التحقق الثنائي",
  mfaSecretLabel: "المفتاح اليدوي (Base32)",
  mfaUriLabel: "رابط تطبيق المصادقة (otpauth)",
  mfaCopySecret: "نسخ المفتاح",
  mfaCopyUri: "نسخ الرابط",
  mfaCopied: "تم النسخ.",
  mfaCodeLabel: "رمز التحقق المكون من 6 أرقام",
  mfaVerifyBtn: "تحقق وتفعيل",
  mfaInvalidCode: "أدخل رمزاً صالحاً من 6 أرقام من تطبيق المصادقة.",
  mfaVerified: "تم تفعيل التحقق الثنائي.",
  mfaDisableBtn: "تعطيل التحقق الثنائي",
  mfaDisableUnavailable: "تعطيل التحقق الثنائي يتطلب إعادة مصادقة في الخادم وهو غير متاح حالياً.",
  mfaUnavailable: "تفعيل التحقق الثنائي غير متاح على هذا الخادم.",
  sessionsTitle: "الجلسة النشطة",
  currentSessionNote: "أنت مسجّل الدخول حالياً على هذا المتصفح.",
  sessionsRevokeUnavailable: "عرض الأجهزة الأخرى وإنهاء جلساتها غير متاح في هذا البناء.",
  signOutBtn: "تسجيل الخروج",
  signOutBusy: "جارٍ الخروج…",
  signOutError: "تعذّر تسجيل الخروج. حاول مجدداً.",
  billingTitle: "الفوترة والاستخدام",
  billingSubtitle: "ملخص للقراءة فقط لباقتك وحدود الاستخدام والمحفظة والفواتير.",
  planLabel: "الباقة الحالية",
  usageLabel: "الاستخدام والحدود",
  walletLabel: "المحفظة المشتركة",
  paymentsTitle: "الفواتير والمدفوعات",
  paymentsCaption: "سجل المدفوعات الأخيرة",
  noPayments: "لا توجد مدفوعات مسجّلة بعد.",
  ledgerTitle: "دفتر الرصيد",
  ledgerCaption: "حركات استخدام وشحن الرصيد الأخيرة",
  noLedger: "لا توجد حركات رصيد بعد.",
  colCredits: "الرصيد",
  colProvider: "المزوّد",
  loadError: "تعذّر تحميل بيانات الحساب.",
  retry: "إعادة المحاولة",
  upgradeCta: "عرض الباقات والأسعار",
  colDate: "التاريخ",
  colAmount: "المبلغ",
  colStatus: "الحالة",
  cardUnavailable: "غير متاح على هذا الخادم.",
  genericError: "تعذّر إتمام الطلب. حاول مجدداً.",
  profileUnavailable: "تحديث الملف غير متاح على هذا الخادم.",
};

export function getSettingsCopy(locale: Locale): SettingsCopy {
  return locale === "ar" ? AR : EN;
}
