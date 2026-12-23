import type { RefObject } from "react";
import {
  AUTH_BADGE,
  AUTH_ERROR_SUMMARY,
  AUTH_ERRORS,
  type AuthErrorCode,
  type AuthFieldConfig,
  type AuthField as AuthFieldName,
  type AuthModeCopy,
} from "../../data/auth";

interface AuthFieldProps {
  readonly field: AuthFieldConfig;
  readonly value: string;
  readonly error: AuthErrorCode | undefined;
  readonly onChange: (name: AuthFieldName, value: string) => void;
}

export function AuthField({ field, value, error, onChange }: AuthFieldProps) {
  const describedBy = error
    ? `auth-${field.name}-error${field.hint ? ` auth-${field.name}-hint` : ""}`
    : field.hint
      ? `auth-${field.name}-hint`
      : undefined;
  return (
    <div className="auth-field">
      <label className="auth-field__label" htmlFor={`auth-${field.name}`}>
        {field.label}
      </label>
      <input
        className="auth-field__input"
        id={`auth-${field.name}`}
        name={field.name}
        type={field.type}
        inputMode={field.inputMode}
        autoComplete={field.autocomplete}
        placeholder={field.placeholder}
        required
        value={value}
        onChange={(event) => onChange(field.name, event.target.value)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy}
        data-auth-input={field.name}
        data-hint-id={field.hint ? `auth-${field.name}-hint` : undefined}
      />
      {field.hint && (
        <p className="auth-field__hint" id={`auth-${field.name}-hint`}>
          {field.hint}
        </p>
      )}
      <p
        className="auth-field__error"
        id={`auth-${field.name}-error`}
        data-auth-error={field.name}
        hidden={!error}
      >
        {error ? AUTH_ERRORS[error] : ""}
      </p>
    </div>
  );
}

interface AlertProps {
  readonly messages: readonly string[];
  readonly formMessage: string | null;
  readonly alertRef: RefObject<HTMLDivElement | null>;
}

export function AuthAlert({ messages, formMessage, alertRef }: AlertProps) {
  const hidden = messages.length === 0 && formMessage === null;
  return (
    <div
      className="auth-form__alert"
      role="alert"
      tabIndex={-1}
      data-auth-alert=""
      hidden={hidden}
      ref={alertRef}
    >
      <p className="auth-form__alert-title">{formMessage ?? AUTH_ERROR_SUMMARY}</p>
      <ul className="auth-form__alert-list" data-auth-alert-list="">
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  );
}

interface SuccessProps {
  readonly copy: AuthModeCopy;
  readonly successRef: RefObject<HTMLDivElement | null>;
  readonly onReset: () => void;
}

export function AuthSuccess({ copy, successRef, onReset }: SuccessProps) {
  return (
    <div
      className="auth-success"
      role="status"
      tabIndex={-1}
      data-auth-success=""
      ref={successRef}
      hidden={false}
    >
      <span className="auth-success__icon" aria-hidden="true">
        <svg
          width={22}
          height={22}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m4.5 12.5 5 5 10-11" />
        </svg>
      </span>
      <span className="badge badge--cobalt">{AUTH_BADGE}</span>
      <h2 className="auth-success__title">{copy.success.title}</h2>
      <p className="auth-success__body">{copy.success.body}</p>
      <button type="button" className="btn btn--secondary" data-auth-reset="" onClick={onReset}>
        {copy.success.reset}
      </button>
    </div>
  );
}
