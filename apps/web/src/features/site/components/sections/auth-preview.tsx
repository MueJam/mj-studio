import { type FormEvent, useRef, useState } from "react";
import { authErrorMessage } from "../../../auth/auth-client";
import type { OtpPurpose } from "../../../auth/otp-auth-client";
import { AUTH_ERRORS, type AuthField as AuthFieldName, type AuthMode } from "../../data/auth";
import { firstInvalidAuthField, validateAuth } from "../../lib/auth";
import { type AuthFormValues, submitAuthCredentials } from "../../lib/auth-submit";
import { AuthOtpStep } from "./auth-otp-step";
import AuthPreviewArt from "./auth-preview-art";
import AuthPreviewCopy from "./auth-preview-copy";
import AuthPreviewForm, { type AuthFormErrors } from "./auth-preview-form";

export interface AuthPreviewProps {
  readonly mode: AuthMode;
}

type Status = "idle" | "submitting" | "success";

const EMPTY_VALUES: AuthFormValues = { email: "", password: "", confirm: "" };

function collectMessages(errors: AuthFormErrors): string[] {
  const messages: string[] = [];
  for (const code of Object.values(errors)) {
    if (!code) continue;
    const text = AUTH_ERRORS[code];
    if (text && !messages.includes(text)) messages.push(text);
  }
  return messages;
}

export function AuthPreview({ mode }: AuthPreviewProps) {
  const titleId = `auth-title-${mode}`;
  const formRef = useRef<HTMLFormElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const successRef = useRef<HTMLDivElement | null>(null);
  const [values, setValues] = useState<AuthFormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [otpState, setOtpState] = useState<{
    email: string;
    purpose: OtpPurpose;
    pendingPassword?: string;
  } | null>(null);

  const handleChange = (name: AuthFieldName, value: string): void => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      if (!(name in previous)) return previous;
      const next = { ...previous };
      delete next[name];
      return next;
    });
  };

  const focusField = (field: string | undefined): void => {
    requestAnimationFrame(() => {
      if (field === undefined) {
        alertRef.current?.focus();
        return;
      }
      formRef.current?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
    });
  };

  const applyOutcome = (outcome: Awaited<ReturnType<typeof submitAuthCredentials>>): void => {
    setValues(EMPTY_VALUES);
    if (outcome.otpEmail !== undefined && outcome.otpPurpose !== undefined) {
      setOtpState({
        email: outcome.otpEmail,
        purpose: outcome.otpPurpose,
        ...(outcome.pendingPassword !== undefined
          ? { pendingPassword: outcome.pendingPassword }
          : {}),
      });
      setStatus("idle");
      return;
    }
    setStatus("success");
    requestAnimationFrame(() => successRef.current?.focus());
    if (outcome.redirectTo !== undefined) {
      window.location.assign(outcome.redirectTo);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (status === "submitting") return;
    const result = validateAuth(mode, {
      email: values.email,
      password: values.password,
      confirm: values.confirm,
    });
    if (!result.value) {
      setErrors(result.errors);
      setFormMessage(null);
      focusField(firstInvalidAuthField(result.errors, mode) ?? undefined);
      return;
    }
    setStatus("submitting");
    setErrors({});
    setFormMessage(null);
    try {
      applyOutcome(await submitAuthCredentials(mode, values));
    } catch (error) {
      setStatus("idle");
      setFormMessage(authErrorMessage(error));
      requestAnimationFrame(() => alertRef.current?.focus());
    }
  };

  const reset = (): void => {
    setValues(EMPTY_VALUES);
    setErrors({});
    setFormMessage(null);
    setStatus("idle");
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLInputElement>('[name="email"]')?.focus(),
    );
  };

  const clearOtp = (): void => {
    setOtpState(null);
    reset();
  };
  const messages = collectMessages(errors);
  if (formMessage !== null && !messages.includes(formMessage)) messages.push(formMessage);
  const success = status === "success";
  const submitting = status === "submitting";
  return (
    <section className="auth ambient-wash" aria-labelledby={titleId}>
      <div className="container auth__grid">
        <AuthPreviewCopy mode={mode} titleId={titleId} />
        {otpState !== null ? (
          <AuthOtpStep
            email={otpState.email}
            purpose={otpState.purpose}
            {...(otpState.pendingPassword !== undefined
              ? { pendingPassword: otpState.pendingPassword }
              : {})}
            onBack={clearOtp}
          />
        ) : (
          <AuthPreviewForm
            mode={mode}
            formRef={formRef}
            alertRef={alertRef}
            successRef={successRef}
            values={values}
            errors={errors}
            messages={messages}
            formMessage={formMessage}
            success={success}
            submitting={submitting}
            onFieldChange={handleChange}
            onSubmit={(event) => void handleSubmit(event)}
            onReset={reset}
          />
        )}
        <AuthPreviewArt mode={mode} />
      </div>
    </section>
  );
}

export default AuthPreview;
