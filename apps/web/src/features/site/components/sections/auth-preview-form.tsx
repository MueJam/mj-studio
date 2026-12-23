import { Icon } from "@muejam/ui";
import type { FormEvent, RefObject } from "react";
import {
  AUTH_COPY,
  AUTH_PREVIEW_NOTE,
  type AuthErrorCode,
  type AuthField as AuthFieldName,
  type AuthMode,
} from "../../data/auth";
import { AuthAlert, AuthField, AuthSuccess } from "./auth-preview-parts";

export type AuthFormValues = { email: string; password: string; confirm: string };
export type AuthFormErrors = Partial<Record<AuthFieldName, AuthErrorCode>>;

interface AuthPreviewFormProps {
  readonly mode: AuthMode;
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly alertRef: RefObject<HTMLDivElement | null>;
  readonly successRef: RefObject<HTMLDivElement | null>;
  readonly values: AuthFormValues;
  readonly errors: AuthFormErrors;
  readonly messages: readonly string[];
  readonly formMessage: string | null;
  readonly success: boolean;
  readonly submitting: boolean;
  readonly onFieldChange: (name: AuthFieldName, value: string) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onReset: () => void;
}

export default function AuthPreviewForm({
  mode,
  formRef,
  alertRef,
  successRef,
  values,
  errors,
  messages,
  formMessage,
  success,
  submitting,
  onFieldChange,
  onSubmit,
  onReset,
}: AuthPreviewFormProps) {
  const copy = AUTH_COPY[mode];
  return (
    <div className="auth__panel">
      <form
        ref={formRef}
        className="auth-form"
        method="post"
        action={`/api/auth/${mode}`}
        data-auth-form=""
        data-mode={mode}
        noValidate
        onSubmit={onSubmit}
        hidden={success}
      >
        <div className="auth-form__head">
          <h2 className="auth-form__kicker">{copy.formKicker}</h2>
          <p className="auth-form__notice">{AUTH_PREVIEW_NOTE}</p>
        </div>

        <AuthAlert messages={messages} formMessage={formMessage} alertRef={alertRef} />

        {copy.fields.map((field) => (
          <AuthField
            key={field.name}
            field={field}
            value={values[field.name] ?? ""}
            error={errors[field.name]}
            onChange={onFieldChange}
          />
        ))}

        <button
          className="btn btn--primary btn--lg auth-form__submit"
          type="submit"
          disabled={submitting}
        >
          {submitting ? "Working..." : copy.submit}
          <Icon name="arrow-right" size={18} />
        </button>

        <noscript>
          <p className="auth-form__noscript">
            This form needs JavaScript to validate each field. Without it, nothing is validated,
            sent or stored.
          </p>
        </noscript>
      </form>

      {success && <AuthSuccess copy={copy} successRef={successRef} onReset={onReset} />}

      <nav className="auth__links" aria-label={copy.linksLabel}>
        {copy.switchLinks.map((link) => (
          <a key={link.href} href={link.href}>
            {link.label}
            <Icon name="arrow-up-right" size={15} />
          </a>
        ))}
      </nav>
    </div>
  );
}
