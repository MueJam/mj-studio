import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ErrorState, OfflineState } from "../../../../components/ui/state-messages";
import { getDictionary } from "../../../../lib/i18n";
import { isLocale } from "../../../../lib/locale";
import {
  buildSignInRedirectPath,
  requireAdminMfaViewer,
  requireWorkspaceViewer,
} from "../../../../modules/account/shell/session-guard";
import { getShellCopy } from "../../../../modules/account/shell/shell-copy";
import { getVisibleWorkspaceNav } from "../../../../modules/account/shell/workspace-nav";
import { WorkspaceShell } from "../../../../modules/account/shell/workspace-shell";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const session = await requireWorkspaceViewer(new Headers(await headers()));
  if (session.status === "unauthenticated") {
    redirect(buildSignInRedirectPath(locale, `/${locale}/projects`));
  }

  const dict = getDictionary(locale);
  const shellCopy = getShellCopy(locale);

  if (session.status === "unavailable") {
    const isOffline = session.reason === "timeout" || session.reason === "network";
    const action = (
      <a
        href={`/${locale}/projects`}
        className="mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
      >
        {shellCopy.reloadAction}
      </a>
    );
    return (
      <main
        id="workspace-main"
        data-surface="app"
        className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center px-4 py-12"
      >
        <h1 className="sr-only">{isOffline ? dict.system.offlineTitle : dict.system.errorTitle}</h1>
        {isOffline ? (
          <OfflineState
            title={dict.system.offlineTitle}
            description={dict.system.offlineBody}
            action={action}
          />
        ) : (
          <ErrorState
            title={dict.system.errorTitle}
            description={dict.system.errorBody}
            action={action}
          />
        )}
      </main>
    );
  }

  const navItems = getVisibleWorkspaceNav(locale, shellCopy, {
    isAdminMfa: requireAdminMfaViewer(session.viewer),
  });

  return (
    <WorkspaceShell locale={locale} viewer={session.viewer} navItems={navItems}>
      {children}
    </WorkspaceShell>
  );
}
