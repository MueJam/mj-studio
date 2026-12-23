import type { RefObject } from "react";
import {
  WAITLIST_COPY,
  WAITLIST_ROLES,
  type WaitlistIntent,
  type WaitlistRole,
} from "../../data/waitlist";
import { type WaitlistErrorCode, waitlistErrorMessage } from "../../lib/waitlist";

interface EmailFieldProps {
  value: string;
  error?: WaitlistErrorCode;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
}

export function WaitlistEmailField({ value, error, inputRef, onChange }: EmailFieldProps) {
  const copy = WAITLIST_COPY;
  return (
    <div className="field">
      <label className="field__label" htmlFor="wl-email">
        {copy.fields.email.label}
      </label>
      <input
        ref={inputRef}
        id="wl-email"
        name="email"
        className="field__input"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder={copy.fields.email.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={320}
        required
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? "wl-email-error" : undefined}
      />
      {error && (
        <p id="wl-email-error" className="field__error">
          {waitlistErrorMessage(error)}
        </p>
      )}
    </div>
  );
}

interface RoleFieldProps {
  value: WaitlistRole;
  error?: WaitlistErrorCode;
  onChange: (role: WaitlistRole) => void;
}

export function WaitlistRoleField({ value, error, onChange }: RoleFieldProps) {
  const copy = WAITLIST_COPY;
  return (
    <div className="field">
      <label className="field__label" htmlFor="wl-role">
        {copy.fields.role.label}
      </label>
      <select
        id="wl-role"
        name="role"
        className="field__input field__select"
        value={value}
        onChange={(event) => onChange(event.target.value as WaitlistRole)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? "wl-role-error" : undefined}
      >
        {WAITLIST_ROLES.map((role) => {
          const option = copy.fields.role.options.find((item) => item.value === role);
          return (
            <option key={role || "none"} value={role}>
              {option?.label ?? role}
            </option>
          );
        })}
      </select>
      {error && (
        <p id="wl-role-error" className="field__error">
          {waitlistErrorMessage(error)}
        </p>
      )}
    </div>
  );
}

interface IntentFieldProps {
  value: WaitlistIntent;
  error?: WaitlistErrorCode;
  onChange: (intent: WaitlistIntent) => void;
}

export function WaitlistIntentField({ value, error, onChange }: IntentFieldProps) {
  const copy = WAITLIST_COPY;
  return (
    <fieldset
      className="field field--fieldset"
      aria-describedby={error ? "wl-intent-error" : undefined}
    >
      <legend className="field__label">{copy.fields.intent.legend}</legend>
      <div className="intent-options">
        {copy.fields.intent.options.map((option) => (
          <label key={option.value} className="intent-option">
            <input
              type="radio"
              name="intent"
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="intent-option__body">
              <span className="intent-option__label">{option.label}</span>
              <span className="intent-option__detail">{option.detail}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p id="wl-intent-error" className="field__error">
          {waitlistErrorMessage(error)}
        </p>
      )}
    </fieldset>
  );
}
