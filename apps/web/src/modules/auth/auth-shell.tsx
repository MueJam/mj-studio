import { BrandLockup } from "../../components/brand";
import { type Locale, localizePath } from "../../lib/locale";
import { getAuthCopy } from "./auth-copy";
import { buildAuthQuery } from "./auth-validation";

export interface AuthShellProps {
  readonly locale: Locale;
  /** Route path relative to locale (e.g. `"/sign-in"`, `"/auth/verify-email"`). */
  readonly routePath: string;
  /** Optional validated `next` path preserved across locale switch. Never pass reset tokens. */
  readonly nextPath?: string;
  /** Optional safe status param preserved on locale switch (e.g. verify-email error flag). */
  readonly children: React.ReactNode;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-ink-muted hover:text-ink";

export function AuthShell({ locale, routePath, nextPath, children }: AuthShellProps) {
  const copy = getAuthCopy(locale);
  const otherLocale: Locale = locale === "ar" ? "en" : "ar";
  const nextQuery = nextPath !== undefined ? buildAuthQuery(nextPath, otherLocale) : "";
  const switchHref = `${localizePath(otherLocale, routePath)}${nextQuery}`;

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="border-b-2 border-border-subtle bg-paper">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-2 sm:px-6">
          <a
            href={`/${locale}`}
            aria-label={copy.brand}
            className="mj-focus-ring inline-flex min-h-11 items-center"
          >
            <BrandLockup variant="color" size="sm" />
          </a>
          <a
            href={switchHref}
            lang={otherLocale}
            hrefLang={otherLocale}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.switchLocaleShort}
          </a>
        </div>
      </header>
      <main
        data-surface="auth"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10 sm:py-14"
      >
        {children}
        <a href={`/${locale}`} className={`${LINK_CLS} self-start`}>
          {copy.backHome}
        </a>
      </main>
    </div>
  );
}
