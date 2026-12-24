import { useState } from "react";
import { PublicRecipePage } from "../recipes/public-recipe-page";

export function RecipeDetailPage({ slug }: { readonly slug: string }) {
  return <PublicRecipePage slug={slug} />;
}

export function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token.trim(), newPassword }),
    });
    setStatus(res.ok ? "Password reset. You can sign in now." : "Invalid or expired reset token.");
  }

  return (
    <section className="mjs-app__card">
      <h1>Reset Password</h1>
      {status !== null ? <p className="mjs-app__notice">{status}</p> : null}
      <form className="mjs-app__form" onSubmit={(e) => void handleSubmit(e)}>
        <label className="mjs-app__field">
          <span>Reset Token</span>
          <input type="text" required value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        <label className="mjs-app__field">
          <span>New Password</span>
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn--primary">
          Reset Password
        </button>
      </form>
    </section>
  );
}

export function VerifyOtpPage() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim(), purpose: "verify_email", code: code.trim() }),
    });
    setStatus(res.ok ? "Email verified." : "Invalid or expired verification code.");
  }

  return (
    <section className="mjs-app__card">
      <h1>Verify Email Code</h1>
      {status !== null ? <p className="mjs-app__notice">{status}</p> : null}
      <form className="mjs-app__form" onSubmit={(e) => void handleSubmit(e)}>
        <label className="mjs-app__field">
          <span>Email</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="mjs-app__field">
          <span>6-digit Code</span>
          <input
            type="text"
            required
            pattern="\d{6}"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn--primary">
          Verify
        </button>
      </form>
    </section>
  );
}
