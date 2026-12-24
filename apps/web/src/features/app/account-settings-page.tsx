import { useEffect, useState } from "react";

export function SettingsPage() {
  const [displayName, setDisplayName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return;
        const d = (await res.json()) as { user?: { displayName?: string } };
        setDisplayName(d.user?.displayName ?? "");
      })
      .catch(() => {});
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/profile", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: displayName.trim() }),
    });
    setStatus(res.ok ? "Profile updated." : "Could not update profile.");
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/profile/change-password", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setStatus(res.ok ? "Password updated." : "Current password is invalid.");
    if (res.ok) {
      setCurrentPassword("");
      setNewPassword("");
    }
  }

  return (
    <section>
      <h1>Account Settings</h1>
      {status !== null ? <p className="mjs-app__notice">{status}</p> : null}
      <div className="mjs-app__grid">
        <form className="mjs-app__form mjs-app__card" onSubmit={(e) => void saveProfile(e)}>
          <h2>Profile</h2>
          <label className="mjs-app__field">
            <span>Display Name</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn--primary">
            Save Profile
          </button>
        </form>
        <form className="mjs-app__form mjs-app__card" onSubmit={(e) => void changePassword(e)}>
          <h2>Change Password</h2>
          <label className="mjs-app__field">
            <span>Current Password</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </label>
          <label className="mjs-app__field">
            <span>New Password</span>
            <input
              type="password"
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn--primary">
            Update Password
          </button>
        </form>
      </div>
    </section>
  );
}
