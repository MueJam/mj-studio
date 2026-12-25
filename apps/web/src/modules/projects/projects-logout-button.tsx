"use client";

import { useState } from "react";
import { Button } from "../../components/ui";
import type { Locale } from "../../lib/locale";

export function ProjectsLogoutButton({ locale }: { readonly locale: Locale }) {
  const [busy, setBusy] = useState(false);
  const label = locale === "ar" ? "تسجيل الخروج" : "Log out";

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      window.location.assign(`/${locale}/login`);
    }
  }

  return (
    <Button
      type="button"
      variant="secondary"
      disabled={busy}
      data-testid="projects-logout"
      onClick={() => void handleLogout()}
    >
      {label}
    </Button>
  );
}
