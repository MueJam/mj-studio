"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input, Tabs } from "../../components/ui";
import { getLocaleDirection, type Locale } from "../../lib/locale";
import { requestPasswordReset } from "./auth-api";
import { type AuthCopy, getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { focusElementById } from "./auth-focus";
import { AuthNotice } from "./auth-notice";
import { validateForgotPassword } from "./auth-validation";
import { ForgotOtpPanel } from "./forgot-otp-panel";

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

function ForgotLinkPanel({ locale, copy }: { readonly locale: Locale; readonly copy: AuthCopy }) {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateForgotPassword({ email });
    setEmailError(errs.email ? copy.invalidEmailError : undefined);
    if (errs.email) return focusElementById("forgot-link-email");
    setBusy(true);
    setNotice(null);
    const res = await requestPasswordReset(email, locale);
    setBusy(false);
    setNotice(
      res.ok
        ? { tone: "success", text: copy.forgotSentNotice }
        : { tone: "error", text: resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec) },
    );
  }

  return (
    <form noValidate className="flex flex-col gap-4 pt-2" onSubmit={(e) => void onSubmit(e)}>
      {notice ? (
        <AuthNotice
          tone={notice.tone}
          message={notice.text}
          testId="forgot-notice"
          focusOnMount={notice.tone === "error"}
        />
      ) : null}
      <Field id="forgot-link-email" label={copy.emailLabel} error={emailError} required>
        <Input
          type="email"
          autoComplete="email"
          dir="ltr"
          data-testid="forgot-email"
          placeholder={copy.emailPlaceholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Button
        type="submit"
        loading={busy}
        loadingLabel={copy.submitting}
        data-testid="forgot-submit"
        className="w-full"
      >
        {copy.submitForgot}
      </Button>
    </form>
  );
}

export function ForgotPasswordForm({ locale }: { readonly locale: Locale }) {
  const copy = getAuthCopy(locale);
  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">{copy.forgotTitle}</h1>
        <p className="m-0 text-small text-ink-muted">{copy.forgotLead}</p>
      </div>
      <Tabs
        label={copy.resetMethodTabsLabel}
        dir={getLocaleDirection(locale)}
        defaultValue="link"
        items={[
          {
            value: "link",
            label: copy.resetByLinkTab,
            content: <ForgotLinkPanel locale={locale} copy={copy} />,
          },
          {
            value: "otp",
            label: copy.resetByOtpTab,
            content: <ForgotOtpPanel locale={locale} copy={copy} />,
          },
        ]}
      />
      <Link href={`/${locale}/sign-in`} className={LINK_CLS}>
        {copy.signInLink}
      </Link>
    </div>
  );
}
