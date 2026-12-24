export function OtpDoneLink({ isReset }: { readonly isReset: boolean }) {
  return (
    <a
      className="btn btn--primary btn--lg auth-form__submit"
      href={isReset ? "/sign-in" : "/projects"}
    >
      {isReset ? "Go to Sign in" : "Open Projects"}
    </a>
  );
}

export function OtpFields({
  isReset,
  code,
  newPassword,
  busy,
  cooldownSec,
  onCodeChange,
  onPasswordChange,
  onResend,
  onBack,
}: {
  readonly isReset: boolean;
  readonly code: string;
  readonly newPassword: string;
  readonly busy: boolean;
  readonly cooldownSec: number;
  readonly onCodeChange: (value: string) => void;
  readonly onPasswordChange: (value: string) => void;
  readonly onResend: () => void;
  readonly onBack: () => void;
}) {
  const submitLabel = isReset ? "Reset password" : "Verify & continue";
  return (
    <>
      <label className="mjs-app__field" htmlFor="auth-otp-code">
        <span>6-digit code</span>
        <input
          id="auth-otp-code"
          name="otp"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => onCodeChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
      </label>
      {isReset ? (
        <label className="mjs-app__field" htmlFor="auth-otp-password">
          <span>New password (10+ chars, upper/lower/digit)</span>
          <input
            id="auth-otp-password"
            name="newPassword"
            type="password"
            minLength={10}
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(e) => onPasswordChange(e.target.value)}
          />
        </label>
      ) : null}
      <button className="btn btn--primary btn--lg auth-form__submit" type="submit" disabled={busy}>
        {busy ? "Verifying..." : submitLabel}
      </button>
      <div className="mjs-app__row">
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          disabled={cooldownSec > 0 || busy}
          onClick={onResend}
        >
          {cooldownSec > 0 ? `Resend in ${cooldownSec}s` : "Resend code"}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onBack}>
          Back
        </button>
      </div>
    </>
  );
}
