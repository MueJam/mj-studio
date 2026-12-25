import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getAuthCopy } from "../../src/modules/auth/auth-copy";
import { ForgotPasswordForm } from "../../src/modules/auth/forgot-password-form";
import { MfaChallengeForm } from "../../src/modules/auth/mfa-challenge-form";
import { ResetPasswordForm } from "../../src/modules/auth/reset-password-form";
import { SignInForm } from "../../src/modules/auth/sign-in-form";
import { SignUpForm } from "../../src/modules/auth/sign-up-form";
import { SystemStateView } from "../../src/modules/auth/system-state-view";
import { VerifyEmailView } from "../../src/modules/auth/verify-email-view";

describe("T-062 auth and system SSR accessibility contracts", () => {
  it("renders sign-in and sign-up with accessible labels, visibility toggle, and LTR credential inputs", () => {
    const signInHtml = renderToStaticMarkup(<SignInForm locale="en" nextPath="/en/projects" />);
    expect(signInHtml).toContain('type="email"');
    expect(signInHtml).toContain('type="password"');
    expect(signInHtml).toContain('dir="ltr"');
    expect(signInHtml).toContain('aria-pressed="false"');
    expect(signInHtml).toContain('href="/en/forgot-password"');
    expect(signInHtml).toContain('href="/en/sign-up?next=%2Fen%2Fprojects"');
    expect(signInHtml).not.toMatch(/\bstyle=/i);

    const signUpHtml = renderToStaticMarkup(<SignUpForm locale="ar" nextPath="/ar/projects" />);
    expect(signUpHtml).toContain(getAuthCopy("ar").signUpTitle);
    expect(signUpHtml).toContain('autoComplete="new-password"');
    expect(signUpHtml).toContain('href="/ar/sign-in?next=%2Far%2Fprojects"');
  });

  it("renders forgot, reset (missing vs valid token), verify-email (error vs default), and MFA forms", () => {
    const forgotHtml = renderToStaticMarkup(<ForgotPasswordForm locale="en" />);
    expect(forgotHtml).toContain('role="tablist"');
    expect(forgotHtml).not.toMatch(/\bstyle=/i);

    const resetMissing = renderToStaticMarkup(<ResetPasswordForm locale="en" initialToken="" />);
    expect(resetMissing).toContain(getAuthCopy("en").tokenMissingTitle);
    expect(resetMissing).not.toContain('type="password"');

    const resetValid = renderToStaticMarkup(
      <ResetPasswordForm locale="en" initialToken="valid-reset-token-12345" />,
    );
    expect(resetValid).toContain('type="password"');
    expect(resetValid).not.toContain("valid-reset-token-12345");

    const verifyError = renderToStaticMarkup(
      <VerifyEmailView locale="ar" errorParam="INVALID_TOKEN" />,
    );
    expect(verifyError).toContain('role="alert"');
    expect(verifyError).toContain('inputMode="numeric"');

    const mfaHtml = renderToStaticMarkup(<MfaChallengeForm locale="en" nextPath="/en/projects" />);
    expect(mfaHtml).toContain('autoComplete="one-time-code"');
  });

  it("renders localized 404, unauthorized, forbidden, 405, and error system views cleanly", () => {
    for (const kind of [
      "not-found",
      "unauthorized",
      "forbidden",
      "method-not-allowed",
      "error",
    ] as const) {
      const html = renderToStaticMarkup(<SystemStateView locale="ar" kind={kind} />);
      expect(html).toContain("<h1");
      expect(html).not.toMatch(/\bstyle=/i);
    }
  });
});
