import { Icon, Notice } from "@muejam/ui";
import { type FormEvent, useState } from "react";
import { authErrorMessage, resetPassword } from "../auth/auth-client";

function queryToken(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

export function ResetPasswordPage() {
  const [token, setToken] = useState(queryToken);
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setMessage(null);
    if (newPassword.length < 10) {
      setStatus("error");
      setMessage("Use at least 10 characters for your new password.");
      return;
    }
    if (newPassword !== confirm) {
      setStatus("error");
      setMessage("Those passwords do not match yet.");
      return;
    }
    setStatus("submitting");
    try {
      const result = await resetPassword({ token: token.trim(), newPassword });
      if (result.error) throw result.error;
      setStatus("success");
      setMessage("Password updated. You can sign in with your new password now.");
    } catch (error) {
      setStatus("error");
      setMessage(authErrorMessage(error));
    }
  }

  return (
    <section className="app-auth" aria-labelledby="reset-title">
      <div className="app-auth__panel">
        <h1 id="reset-title" className="app-auth__title">
          Choose a <em className="italic-accent">new password.</em>
        </h1>
        <p className="app-auth__lede">
          Enter a new password of at least 10 characters. This reset link works once and expires
          after one hour.
        </p>
        {message !== null ? (
          <Notice tone={status === "error" ? "error" : "success"}>{message}</Notice>
        ) : null}
        {status === "success" ? (
          <div className="app-auth__form">
            <a className="btn btn--primary" href="/sign-in">
              Continue to sign in
              <Icon name="arrow-right" size={17} />
            </a>
          </div>
        ) : (
          <form className="app-auth__form" onSubmit={(event) => void handleSubmit(event)}>
            <label className="mjs-app__field" htmlFor="reset-token">
              <span>Reset token</span>
              <input
                id="reset-token"
                name="token"
                type="text"
                autoComplete="off"
                required
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </label>
            <label className="mjs-app__field" htmlFor="reset-password">
              <span>New password</span>
              <input
                id="reset-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </label>
            <label className="mjs-app__field" htmlFor="reset-confirm">
              <span>Confirm new password</span>
              <input
                id="reset-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </label>
            <button className="btn btn--primary" type="submit" disabled={status === "submitting"}>
              {status === "submitting" ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
        <nav className="app-auth__links" aria-label="Account help">
          <a href="/sign-in">Back to sign in</a>
          <a href="/forgot-password">Request a new link</a>
        </nav>
      </div>
    </section>
  );
}
