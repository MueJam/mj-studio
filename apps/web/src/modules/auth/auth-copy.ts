import type { Locale } from "../../lib/locale";

export interface AuthCopy {
  readonly brand: string;
  readonly signInTitle: string;
  readonly signUpTitle: string;
  readonly signInLead: string;
  readonly signUpLead: string;
  readonly signInTab: string;
  readonly signUpTab: string;
  readonly nameLabel: string;
  readonly namePlaceholder: string;
  readonly emailLabel: string;
  readonly emailPlaceholder: string;
  readonly passwordLabel: string;
  readonly passwordPlaceholder: string;
  readonly passwordHint: string;
  readonly submitSignIn: string;
  readonly submitSignUp: string;
  readonly submitting: string;
  readonly invalidCredentials: string;
  readonly emailExists: string;
  readonly passwordTooShort: string;
  readonly emailInvalid: string;
  readonly networkError: string;
  readonly backHome: string;
}

const EN_COPY: AuthCopy = {
  brand: "Muejam Studio",
  signInTitle: "Sign in to Muejam Studio",
  signUpTitle: "Create your account",
  signInLead: "Open your projects, cloud assets, and cutting-room edits.",
  signUpLead: "Start editing locally in your browser and save projects to the cloud.",
  signInTab: "Sign in",
  signUpTab: "Create account",
  nameLabel: "Display name",
  namePlaceholder: "e.g. Youssef",
  emailLabel: "Email address",
  emailPlaceholder: "you@example.com",
  passwordLabel: "Password",
  passwordPlaceholder: "Enter your password",
  passwordHint: "Use at least 10 characters when creating an account.",
  submitSignIn: "Sign in",
  submitSignUp: "Create account",
  submitting: "Please wait…",
  invalidCredentials: "Invalid email or password. Please try again.",
  emailExists: "An account with this email already exists. Try signing in instead.",
  passwordTooShort: "Password must be at least 10 characters.",
  emailInvalid: "Please enter a valid email address.",
  networkError: "Could not reach the authentication server. Please try again.",
  backHome: "Back to home",
};

const AR_COPY: AuthCopy = {
  brand: "استوديو معجم",
  signInTitle: "تسجيل الدخول إلى استوديو معجم",
  signUpTitle: "إنشاء حساب جديد",
  signInLead: "افتح مشاريعك وملفاتك السحابية وتعديلات غرفة المونتاج.",
  signUpLead: "ابدأ المونتاج محلياً في متصفحك واحفظ مشاريعك على السحابة.",
  signInTab: "تسجيل الدخول",
  signUpTab: "إنشاء حساب",
  nameLabel: "الاسم",
  namePlaceholder: "مثال: يوسف",
  emailLabel: "البريد الإلكتروني",
  emailPlaceholder: "you@example.com",
  passwordLabel: "كلمة المرور",
  passwordPlaceholder: "أدخل كلمة المرور",
  passwordHint: "استخدم 10 أحرف على الأقل عند إنشاء حساب جديد.",
  submitSignIn: "تسجيل الدخول",
  submitSignUp: "إنشاء الحساب",
  submitting: "جارٍ المتابعة…",
  invalidCredentials: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  emailExists: "يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل. جرّب تسجيل الدخول.",
  passwordTooShort: "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل.",
  emailInvalid: "يرجى إدخال بريد إلكتروني صحيح.",
  networkError: "تعذّر الاتصال بخادم المصادقة. حاول مرة أخرى.",
  backHome: "العودة إلى الرئيسية",
};

export function getAuthCopy(locale: Locale): AuthCopy {
  return locale === "ar" ? AR_COPY : EN_COPY;
}

/** Rejects open redirects (`//`, external origins, backslashes) and falls back to `/{locale}/projects`. */
export function resolveSafeNextPath(rawNext: string | undefined, locale: Locale): string {
  const fallback = `/${locale}/projects`;
  if (rawNext === undefined) return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}
