import { useEffect, useState } from "react";

interface BrandKitItem {
  readonly id: string;
  readonly name: string;
  readonly logoMimeType: string | null;
}

async function fetchBrandKits(): Promise<readonly BrandKitItem[]> {
  const res = await fetch("/api/brand-kits", { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(
      res.status === 401 ? "Sign in to manage brand kits." : "Could not load brand kits.",
    );
  }
  const data = (await res.json()) as { brandKits?: BrandKitItem[] };
  return data.brandKits ?? [];
}

export function BrandKitsPage() {
  const [kits, setKits] = useState<readonly BrandKitItem[]>([]);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchBrandKits()
      .then((items) => {
        if (active) setKits(items);
      })
      .catch((err: unknown) => {
        if (active) setNotice(err instanceof Error ? err.message : "Could not load brand kits.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await fetch("/api/brand-kits", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        fontsJson: {},
        paletteJson: {},
        captionPresetJson: {},
      }),
    });
    if (!res.ok) {
      setNotice("Could not create brand kit.");
      return;
    }
    const data = (await res.json()) as { brandKit: BrandKitItem };
    setKits((prev) => [data.brandKit, ...prev]);
    setName("");
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/brand-kits/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (res.ok) setKits((prev) => prev.filter((k) => k.id !== id));
  }

  return (
    <section>
      <div className="mjs-app__header">
        <h1>Brand Kits</h1>
      </div>
      {notice !== null ? <p className="mjs-app__notice">{notice}</p> : null}
      <form className="mjs-app__row" onSubmit={(e) => void handleCreate(e)}>
        <input
          type="text"
          placeholder="New brand kit name"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn--primary">
          Add Brand Kit
        </button>
      </form>
      <div className="mjs-app__grid">
        {kits.map((kit) => (
          <article key={kit.id} className="mjs-app__card">
            <h2>{kit.name}</h2>
            <p className="mjs-app__muted">
              {kit.logoMimeType ? `Logo: ${kit.logoMimeType}` : "No logo uploaded yet."}
            </p>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void handleDelete(kit.id)}
            >
              Delete
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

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
