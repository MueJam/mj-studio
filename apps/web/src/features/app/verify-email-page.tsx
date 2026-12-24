import { Icon, Notice } from "@muejam/ui";
import { type FormEvent, useState } from "react";
import { authErrorMessage, sendVerificationEmail } from "../auth/auth-client";

function queryError(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("error") ?? "";
}

export function VerifyEmailPage() {
  const [failed, setFailed] = useState(() => queryError().length > 0);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function resend(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!email.trim()) return;
    setSending(true);
    setNotice(null);
    try {
      const result = await sendVerificationEmail({
        email: email.trim(),
        callbackURL: "/auth/verify-email",
      });
      if (result.error) throw result.error;
      setFailed(false);
      setNotice("A fresh verification link is on its way.");
    } catch (err) {
      setFailed(true);
      setNotice(authErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="app-auth" aria-labelledby="verify-title">
      <div className="app-auth__panel">
        <h1 id="verify-title" className="app-auth__title">
          {failed ? (
            <>
              Link <em className="italic-accent">expired.</em>
            </>
          ) : (
            <>
              Email <em className="italic-accent">verified.</em>
            </>
          )}
        </h1>
        <p className="app-auth__lede">
          {failed
            ? "That verification link is invalid or has expired. Enter your email and we will send a new one."
            : "Your email address is confirmed and your session is active. Open Studio to start editing."}
        </p>
        {notice !== null ? <Notice tone={failed ? "error" : "success"}>{notice}</Notice> : null}
        {!failed ? (
          <div className="app-auth__form">
            <a className="btn btn--primary" href="/studio">
              Open Studio
              <Icon name="arrow-right" size={17} />
            </a>
          </div>
        ) : (
          <form className="app-auth__form" onSubmit={(event) => void resend(event)}>
            <label className="mjs-app__field" htmlFor="verify-email">
              <span>Email address</span>
              <input
                id="verify-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button className="btn btn--primary" type="submit" disabled={sending}>
              {sending ? "Sending…" : "Resend verification link"}
            </button>
          </form>
        )}
        <nav className="app-auth__links" aria-label="Account help">
          <a href="/sign-in">Sign in</a>
          <a href="/sign-up">Create another account</a>
        </nav>
      </div>
    </section>
  );
}
