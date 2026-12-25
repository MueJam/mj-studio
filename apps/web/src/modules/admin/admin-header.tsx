import { BrandLockup } from "../../components/brand";
import type { Locale } from "../../lib/locale";
import { WorkspaceLocaleSwitcher } from "../account/shell/workspace-locale-switcher";
import type { AdminCopy } from "./admin-copy";
import { AdminSignOutButton } from "./admin-sign-out-button";

export function AdminHeader({
  locale,
  copy,
  showSignOut,
}: {
  readonly locale: Locale;
  readonly copy: AdminCopy;
  readonly showSignOut: boolean;
}) {
  return (
    <header className="border-b-2 border-border bg-paper-raised">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <a
          href={`/${locale}/admin/payments`}
          aria-label={copy.title}
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2"
        >
          <BrandLockup variant="color" size="sm" />
        </a>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/${locale}/projects`}
            data-testid="admin-back-projects"
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper px-3 text-small font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.backToProjects}
          </a>
          <WorkspaceLocaleSwitcher
            locale={locale}
            label={copy.localeLabel}
            shortLabel={copy.localeShort}
          />
          {showSignOut ? <AdminSignOutButton locale={locale} copy={copy} /> : null}
        </div>
      </div>
    </header>
  );
}
