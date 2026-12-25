"use client";

import { Button, Field, Input } from "../../components/ui";
import type { AuthCopy } from "./auth-copy";
import type { SignUpErrors } from "./auth-validation";
import { PasswordField } from "./password-field";

export function SignUpFields({
  copy,
  name,
  email,
  password,
  confirmPassword,
  fieldErrors,
  busy,
  onName,
  onEmail,
  onPassword,
  onConfirm,
  onSubmit,
}: {
  readonly copy: AuthCopy;
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
  readonly fieldErrors: SignUpErrors;
  readonly busy: boolean;
  readonly onName: (v: string) => void;
  readonly onEmail: (v: string) => void;
  readonly onPassword: (v: string) => void;
  readonly onConfirm: (v: string) => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}) {
  const passwordErr =
    fieldErrors.password === "password_too_short"
      ? copy.passwordTooShortError
      : fieldErrors.password === "password_too_long"
        ? copy.passwordTooLongError
        : undefined;

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={onSubmit}>
      <Field id="signup-name" label={copy.nameLabel}>
        <Input
          autoComplete="name"
          placeholder={copy.namePlaceholder}
          value={name}
          onChange={(e) => onName(e.target.value)}
        />
      </Field>
      <Field
        id="signup-email"
        label={copy.emailLabel}
        error={fieldErrors.email ? copy.invalidEmailError : undefined}
        required
      >
        <Input
          type="email"
          autoComplete="email"
          dir="ltr"
          data-testid="auth-email"
          placeholder={copy.emailPlaceholder}
          value={email}
          onChange={(e) => onEmail(e.target.value)}
        />
      </Field>
      <PasswordField
        id="signup-password"
        label={copy.passwordLabel}
        value={password}
        onChange={onPassword}
        autoComplete="new-password"
        placeholder={copy.passwordPlaceholder}
        description={copy.passwordHint}
        error={passwordErr}
        showLabel={copy.showPassword}
        hideLabel={copy.hidePassword}
        testId="auth-password"
      />
      <PasswordField
        id="signup-confirm"
        label={copy.confirmPasswordLabel}
        value={confirmPassword}
        onChange={onConfirm}
        autoComplete="new-password"
        placeholder={copy.confirmPasswordPlaceholder}
        error={fieldErrors.confirmPassword ? copy.passwordMismatchError : undefined}
        showLabel={copy.showPassword}
        hideLabel={copy.hidePassword}
        testId="auth-confirm-password"
      />
      <Button
        type="submit"
        loading={busy}
        loadingLabel={copy.submitting}
        data-testid="auth-submit"
        className="w-full"
      >
        {copy.submitSignUp}
      </Button>
    </form>
  );
}
