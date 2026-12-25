import { getDictionary, interpolate } from "../../lib/i18n";
import type { Locale } from "../../lib/locale";
import type { AuthApiFailureKind } from "./auth-api";
import { resolveSafeAuthNext } from "./auth-validation";

export interface AuthCopy {
  readonly brand: string;
  readonly backHome: string;
  readonly openStudio: string;
  readonly switchLocaleLabel: string;
  readonly switchLocaleShort: string;
  readonly signInTitle: string;
  readonly signInLead: string;
  readonly signUpTitle: string;
  readonly signUpLead: string;
  readonly forgotTitle: string;
  readonly forgotLead: string;
  readonly resetTitle: string;
  readonly resetLead: string;
  readonly verifyTitle: string;
  readonly verifyLead: string;
  readonly mfaTitle: string;
  readonly mfaLead: string;
  readonly nameLabel: string;
  readonly namePlaceholder: string;
  readonly emailLabel: string;
  readonly emailPlaceholder: string;
  readonly passwordLabel: string;
  readonly passwordPlaceholder: string;
  readonly confirmPasswordLabel: string;
  readonly confirmPasswordPlaceholder: string;
  readonly newPasswordLabel: string;
  readonly codeLabel: string;
  readonly codePlaceholder: string;
  readonly codeHint: string;
  readonly passwordHint: string;
  readonly otpPasswordHint: string;
  readonly showPassword: string;
  readonly hidePassword: string;
  readonly submitSignIn: string;
  readonly submitSignUp: string;
  readonly submitForgot: string;
  readonly submitSendCode: string;
  readonly submitReset: string;
  readonly submitVerifyCode: string;
  readonly submitMfa: string;
  readonly submitting: string;
  readonly forgotLink: string;
  readonly noAccountPrompt: string;
  readonly createAccountLink: string;
  readonly haveAccountPrompt: string;
  readonly signInLink: string;
  readonly resetMethodTabsLabel: string;
  readonly resetByLinkTab: string;
  readonly resetByOtpTab: string;
  readonly resendCode: string;
  readonly resendReadyStatus: string;
  readonly resendCooldownTemplate: string;
  readonly codeSentNotice: string;
  readonly verificationSentNotice: string;
  readonly verificationCompleteNotice: string;
  readonly passwordResetSuccessNotice: string;
  readonly forgotSentNotice: string;
  readonly emailVerifiedBanner: string;
  readonly tokenMissingTitle: string;
  readonly tokenMissingBody: string;
  readonly verifyExpiredTitle: string;
  readonly verifyExpiredBody: string;
  readonly requestNewResetLink: string;
  readonly goToVerifyLink: string;
  readonly invalidEmailError: string;
  readonly passwordRequiredError: string;
  readonly passwordTooShortError: string;
  readonly passwordTooLongError: string;
  readonly passwordComplexityError: string;
  readonly passwordMismatchError: string;
  readonly codeInvalidError: string;
  readonly invalidCredentialsError: string;
  readonly emailNotVerifiedError: string;
  readonly emailExistsError: string;
  readonly invalidOrExpiredTokenError: string;
  readonly invalidOtpError: string;
  readonly otpLockedError: string;
  readonly mfaInvalidError: string;
  readonly mfaReplayedError: string;
  readonly rateLimitedError: string;
  readonly rateLimitedWithSecondsTemplate: string;
  readonly unavailableError: string;
  readonly networkError: string;
  readonly unauthorizedTitle: string;
  readonly unauthorizedBody: string;
  readonly forbiddenTitle: string;
  readonly forbiddenBody: string;
  readonly notFoundTitle: string;
  readonly notFoundBody: string;
  readonly methodNotAllowedTitle: string;
  readonly methodNotAllowedBody: string;
  readonly errorTitle: string;
  readonly errorBody: string;
  readonly retryLabel: string;
}

function buildCopy(locale: Locale): AuthCopy {
  const dict = getDictionary(locale);
  const a = dict.auth;
  const s = dict.system;
  if (locale === "ar") {
    return {
      brand: dict.common.brand,
      backHome: dict.common.backHome,
      openStudio: dict.common.openStudio,
      switchLocaleLabel: dict.common.switchLocaleLabel,
      switchLocaleShort: dict.common.switchLocaleShort,
      signInTitle: a.signInTitle,
      signInLead: a.signInLead,
      signUpTitle: a.signUpTitle,
      signUpLead: a.signUpLead,
      forgotTitle: a.forgotTitle,
      forgotLead: a.forgotLead,
      resetTitle: a.resetTitle,
      resetLead: a.resetLead,
      verifyTitle: a.verifyTitle,
      verifyLead: a.verifyLead,
      mfaTitle: "التحقق الثنائي",
      mfaLead: "أدخل الرمز المكون من 6 أرقام من تطبيق المصادقة لإكمال الدخول.",
      nameLabel: a.displayNameLabel,
      namePlaceholder: "مثال: يوسف",
      emailLabel: a.emailLabel,
      emailPlaceholder: "you@example.com",
      passwordLabel: a.passwordLabel,
      passwordPlaceholder: "أدخل كلمة المرور",
      confirmPasswordLabel: "تأكيد كلمة المرور",
      confirmPasswordPlaceholder: "أعد إدخال كلمة المرور",
      newPasswordLabel: "كلمة المرور الجديدة",
      codeLabel: "رمز التحقق",
      codePlaceholder: "123456",
      codeHint: "أدخل الرمز المكون من 6 أرقام المرسل إلى بريدك الإلكتروني.",
      passwordHint: "استخدم 10 أحرف على الأقل عند إنشاء حساب جديد.",
      otpPasswordHint: "10 أحرف على الأقل وتشمل حرفاً كبيراً وصغيراً ورقماً.",
      showPassword: "إظهار كلمة المرور",
      hidePassword: "إخفاء كلمة المرور",
      submitSignIn: a.submitSignIn,
      submitSignUp: a.submitSignUp,
      submitForgot: a.submitForgot,
      submitSendCode: "إرسال رمز التحقق",
      submitReset: a.submitReset,
      submitVerifyCode: "تأكيد البريد الإلكتروني",
      submitMfa: "تأكيد الدخول",
      submitting: "جارٍ المتابعة…",
      forgotLink: "نسيت كلمة المرور؟",
      noAccountPrompt: "ليس لديك حساب؟",
      createAccountLink: "إنشاء حساب",
      haveAccountPrompt: "لديك حساب بالفعل؟",
      signInLink: "تسجيل الدخول",
      resetMethodTabsLabel: "طريقة إعادة تعيين كلمة المرور",
      resetByLinkTab: "رابط بالبريد",
      resetByOtpTab: "رمز تحقق (OTP)",
      resendCode: "إعادة إرسال الرمز",
      resendReadyStatus: "يمكنك الآن طلب رمز تحقق جديد.",
      resendCooldownTemplate: "إعادة الإرسال بعد {seconds} ثانية",
      codeSentNotice: "إذا كان الحساب مسجّلاً، فقد أرسلنا رمزاً من 6 أرقام إلى بريدك.",
      verificationSentNotice: a.verificationSentNotice,
      verificationCompleteNotice: "تم تفعيل بريدك الإلكتروني. يمكنك الآن تسجيل الدخول.",
      passwordResetSuccessNotice: "تم تحديث كلمة المرور. سجّل الدخول بكلمتك الجديدة.",
      forgotSentNotice: "إذا كان هناك حساب بهذا البريد، فقد أرسلنا رابط إعادة التعيين.",
      emailVerifiedBanner: "تم تفعيل بريدك الإلكتروني بنجاح. سجّل الدخول للمتابعة.",
      tokenMissingTitle: "رابط إعادة التعيين غير صالح أو منتهي",
      tokenMissingBody: "اطلب رابطاً جديداً لإعادة تعيين كلمة المرور للمتابعة.",
      verifyExpiredTitle: "تعذّر تأكيد رابط التفعيل",
      verifyExpiredBody: "قد يكون الرابط منتهياً أو مستخدماً من قبل. اطلب رمز تحقق جديداً أدناه.",
      requestNewResetLink: "طلب رابط جديد",
      goToVerifyLink: "صفحة تفعيل البريد",
      invalidEmailError: "يرجى إدخال بريد إلكتروني صحيح.",
      passwordRequiredError: "يرجى إدخال كلمة المرور.",
      passwordTooShortError: "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل.",
      passwordTooLongError: "يجب ألا تتجاوز كلمة المرور 128 حرفاً.",
      passwordComplexityError:
        "يجب أن تشمل كلمة المرور حرفاً كبيراً وصغيراً ورقماً (10 أحرف على الأقل).",
      passwordMismatchError: "كلمتا المرور غير متطابقتين.",
      codeInvalidError: "أدخل رمزاً مكوناً من 6 أرقام فقط.",
      invalidCredentialsError: a.invalidCredentialsError,
      emailNotVerifiedError:
        "بريدك الإلكتروني غير مفعّل بعد. افتح رسالة التفعيل أو اطلب رمزاً جديداً.",
      emailExistsError: "يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل. جرّب تسجيل الدخول.",
      invalidOrExpiredTokenError: "رابط إعادة التعيين غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.",
      invalidOtpError: "رمز التحقق غير صحيح أو انتهت صلاحيته.",
      otpLockedError: "تجاوزت عدد المحاولات المسموح بها لهذا الرمز. اطلب رمزاً جديداً.",
      mfaInvalidError: "رمز التحقق الثنائي غير صحيح. حاول مرة أخرى.",
      mfaReplayedError: "تم استخدام هذا الرمز بالفعل. انتظر الرمز التالي وحاول مجدداً.",
      rateLimitedError: "طلبات كثيرة في وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.",
      rateLimitedWithSecondsTemplate: "طلبات كثيرة في وقت قصير. حاول مرة أخرى بعد {seconds} ثانية.",
      unavailableError: "هذه الخدمة غير مفعّلة حالياً على الخادم.",
      networkError: "تعذّر الاتصال بخادم المصادقة. حاول مرة أخرى.",
      unauthorizedTitle: "تسجيل الدخول مطلوب",
      unauthorizedBody: "سجّل الدخول بحسابك للمتابعة إلى هذه الصفحة.",
      forbiddenTitle: s.forbiddenTitle,
      forbiddenBody: s.forbiddenBody,
      notFoundTitle: s.notFoundTitle,
      notFoundBody: s.notFoundBody,
      methodNotAllowedTitle: s.methodNotAllowedTitle,
      methodNotAllowedBody: s.methodNotAllowedBody,
      errorTitle: s.errorTitle,
      errorBody: s.errorBody,
      retryLabel: dict.common.retry,
    };
  }
  return {
    brand: dict.common.brand,
    backHome: dict.common.backHome,
    openStudio: dict.common.openStudio,
    switchLocaleLabel: dict.common.switchLocaleLabel,
    switchLocaleShort: dict.common.switchLocaleShort,
    signInTitle: a.signInTitle,
    signInLead: a.signInLead,
    signUpTitle: a.signUpTitle,
    signUpLead: a.signUpLead,
    forgotTitle: a.forgotTitle,
    forgotLead: a.forgotLead,
    resetTitle: a.resetTitle,
    resetLead: a.resetLead,
    verifyTitle: a.verifyTitle,
    verifyLead: a.verifyLead,
    mfaTitle: "Two-factor verification",
    mfaLead: "Enter the 6-digit code from your authenticator app to finish signing in.",
    nameLabel: a.displayNameLabel,
    namePlaceholder: "e.g. Youssef",
    emailLabel: a.emailLabel,
    emailPlaceholder: "you@example.com",
    passwordLabel: a.passwordLabel,
    passwordPlaceholder: "Enter your password",
    confirmPasswordLabel: "Confirm password",
    confirmPasswordPlaceholder: "Re-enter your password",
    newPasswordLabel: "New password",
    codeLabel: "Verification code",
    codePlaceholder: "123456",
    codeHint: "Enter the 6-digit code sent to your email address.",
    passwordHint: "Use at least 10 characters when creating an account.",
    otpPasswordHint: "At least 10 characters with uppercase, lowercase, and a number.",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submitSignIn: a.submitSignIn,
    submitSignUp: a.submitSignUp,
    submitForgot: a.submitForgot,
    submitSendCode: "Send verification code",
    submitReset: a.submitReset,
    submitVerifyCode: "Verify email",
    submitMfa: "Verify code",
    submitting: "Please wait…",
    forgotLink: "Forgot password?",
    noAccountPrompt: "New here?",
    createAccountLink: "Create account",
    haveAccountPrompt: "Already have an account?",
    signInLink: "Sign in",
    resetMethodTabsLabel: "Password reset method",
    resetByLinkTab: "Email link",
    resetByOtpTab: "6-digit code",
    resendCode: "Resend code",
    resendReadyStatus: "You can request a new verification code now.",
    resendCooldownTemplate: "Resend available in {seconds}s",
    codeSentNotice: "If an account matches that email, we sent a 6-digit code.",
    verificationSentNotice: a.verificationSentNotice,
    verificationCompleteNotice: "Your email is verified. You can sign in now.",
    passwordResetSuccessNotice: "Your password has been updated. Sign in with your new password.",
    forgotSentNotice: "If an account exists for that email, we sent a password reset link.",
    emailVerifiedBanner: "Your email address is verified. Sign in to continue.",
    tokenMissingTitle: "Reset link is missing or expired",
    tokenMissingBody: "Request a fresh password reset link to continue.",
    verifyExpiredTitle: "Could not verify that link",
    verifyExpiredBody:
      "This verification link may have expired or already been used. Request a new code below.",
    requestNewResetLink: "Request new link",
    goToVerifyLink: "Verify email",
    invalidEmailError: "Please enter a valid email address.",
    passwordRequiredError: "Please enter your password.",
    passwordTooShortError: "Password must be at least 10 characters.",
    passwordTooLongError: "Password must be 128 characters or fewer.",
    passwordComplexityError: "Use at least 10 characters with uppercase, lowercase, and a number.",
    passwordMismatchError: "Passwords do not match.",
    codeInvalidError: "Enter a 6-digit numeric code.",
    invalidCredentialsError: a.invalidCredentialsError,
    emailNotVerifiedError:
      "Your email address is not verified yet. Open the verification email or request a new code.",
    emailExistsError: "An account with this email already exists. Try signing in instead.",
    invalidOrExpiredTokenError: "That reset link is invalid or expired. Request a new one.",
    invalidOtpError: "That verification code is invalid or expired.",
    otpLockedError: "Too many failed attempts for this code. Request a new code.",
    mfaInvalidError: "That authenticator code is invalid. Please try again.",
    mfaReplayedError: "That code was already used. Wait for the next code and try again.",
    rateLimitedError: "Too many requests. Please wait a moment and try again.",
    rateLimitedWithSecondsTemplate: "Too many requests. Try again in {seconds} seconds.",
    unavailableError: "This authentication action is not currently enabled on the server.",
    networkError: "Could not reach the authentication server. Please try again.",
    unauthorizedTitle: "Sign in required",
    unauthorizedBody: "Sign in with your account to open this page.",
    forbiddenTitle: s.forbiddenTitle,
    forbiddenBody: s.forbiddenBody,
    notFoundTitle: s.notFoundTitle,
    notFoundBody: s.notFoundBody,
    methodNotAllowedTitle: s.methodNotAllowedTitle,
    methodNotAllowedBody: s.methodNotAllowedBody,
    errorTitle: s.errorTitle,
    errorBody: s.errorBody,
    retryLabel: dict.common.retry,
  };
}

export function getAuthCopy(locale: Locale): AuthCopy {
  return buildCopy(locale);
}

export function resolveAuthFailureMessage(
  copy: AuthCopy,
  kind: AuthApiFailureKind,
  retryAfterSec?: number | null,
): string {
  switch (kind) {
    case "invalid_credentials":
      return copy.invalidCredentialsError;
    case "email_not_verified":
      return copy.emailNotVerifiedError;
    case "email_exists":
      return copy.emailExistsError;
    case "invalid_or_expired_token":
      return copy.invalidOrExpiredTokenError;
    case "invalid_otp":
      return copy.invalidOtpError;
    case "otp_locked":
      return copy.otpLockedError;
    case "mfa_invalid":
      return copy.mfaInvalidError;
    case "mfa_replayed":
      return copy.mfaReplayedError;
    case "rate_limited":
      return typeof retryAfterSec === "number" && retryAfterSec > 0
        ? interpolate(copy.rateLimitedWithSecondsTemplate, { seconds: String(retryAfterSec) })
        : copy.rateLimitedError;
    case "unavailable":
      return copy.unavailableError;
    case "invalid_request":
    case "network_error":
    case "mfa_required":
      return copy.networkError;
  }
}

export const resolveSafeNextPath = resolveSafeAuthNext;
