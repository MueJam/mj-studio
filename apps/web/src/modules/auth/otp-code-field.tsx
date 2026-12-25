"use client";

import { useEffect, useState } from "react";
import { Field, Input } from "../../components/ui";
import { interpolate } from "../../lib/i18n";

export const OTP_RESEND_COOLDOWN_SEC = 60;

export function useResendCooldown(initialSeconds = 0): {
  readonly remainingSec: number;
  readonly statusAnnouncement: string;
  readonly start: (seconds?: number, message?: string) => void;
} {
  const [remainingSec, setRemainingSec] = useState(initialSeconds);
  const [statusAnnouncement, setStatusAnnouncement] = useState("");

  useEffect(() => {
    if (remainingSec <= 0) return;
    const timer = window.setTimeout(() => {
      setRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1_000);
    return () => window.clearTimeout(timer);
  }, [remainingSec]);

  function start(seconds = OTP_RESEND_COOLDOWN_SEC, message = ""): void {
    const safeSec = Math.max(0, Math.floor(seconds));
    setRemainingSec(safeSec);
    if (message.length > 0) setStatusAnnouncement(message);
  }

  return { remainingSec, statusAnnouncement, start };
}

export interface OtpCodeFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly testId?: string;
}

export function OtpCodeField({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled = false,
  testId,
}: OtpCodeFieldProps) {
  return (
    <Field id={id} label={label} description={hint} error={error} required>
      <Input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        dir="ltr"
        data-testid={testId}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
        className="font-mono tracking-widest tabular-nums"
      />
    </Field>
  );
}

export function ResendCooldownText({
  remainingSec,
  template,
  readyText,
}: {
  readonly remainingSec: number;
  readonly template: string;
  readonly readyText: string;
}) {
  const [wasCooling, setWasCooling] = useState(remainingSec > 0);
  const [politeText, setPoliteText] = useState("");

  useEffect(() => {
    if (remainingSec > 0) {
      setWasCooling(true);
      return;
    }
    if (wasCooling) {
      setWasCooling(false);
      setPoliteText(readyText);
    }
  }, [remainingSec, wasCooling, readyText]);

  return (
    <>
      {remainingSec > 0 ? (
        <span className="text-small text-ink-muted tabular-nums">
          {interpolate(template, { seconds: String(remainingSec) })}
        </span>
      ) : null}
      <span role="status" aria-live="polite" className="mj-sr-only">
        {politeText}
      </span>
    </>
  );
}
