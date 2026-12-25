"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { verifyMfaCode } from "./auth-api";
import { getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { AuthNotice } from "./auth-notice";
import { resolveSafeAuthNext, validateSixDigitCode } from "./auth-validation";
import { OtpCodeField } from "./otp-code-field";

export interface MfaChallengeFormProps {
  readonly locale: Locale;
  readonly nextPath?: string;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function MfaChallengeForm({ locale, nextPath }: MfaChallengeFormProps) {
  const copy = getAuthCopy(locale);
  const safeNext = resolveSafeAuthNext(nextPath, locale);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (validateSixDigitCode(code) !== null) {
      setError(copy.codeInvalidError);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await verifyMfaCode(code);
    setBusy(false);
    if (res.ok) {
      window.location.assign(safeNext);
      return;
    }
    setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
  }

  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">{copy.mfaTitle}</h1>
        <p className="m-0 text-small text-ink-muted">{copy.mfaLead}</p>
      </div>
      {error !== null ? (
        <AuthNotice tone="error" message={error} testId="mfa-error" focusOnMount />
      ) : null}
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
        <OtpCodeField
          id="mfa-code"
          label={copy.codeLabel}
          value={code}
          onChange={setCode}
          placeholder={copy.codePlaceholder}
          testId="mfa-code-input"
        />
        <Button
          type="submit"
          loading={busy}
          loadingLabel={copy.submitting}
          data-testid="mfa-submit"
          className="w-full"
        >
          {copy.submitMfa}
        </Button>
      </form>
      <Link href={`/${locale}/sign-in`} className={LINK_CLS}>
        {copy.signInLink}
      </Link>
    </div>
  );
}
