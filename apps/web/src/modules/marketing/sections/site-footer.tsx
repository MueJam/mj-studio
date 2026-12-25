import Link from "next/link";
import { BrandWordmark } from "../../../components/brand";
import { ConsentPreferencesButton } from "../../../components/consent/consent-preferences-button";
import { formatCopyright, getDictionary, type Locale, localizePath } from "../../../lib/i18n";

export interface SiteFooterProps {
  readonly locale: Locale;
}

const CROSS_GROUP_PREFIXES = ["/studio", "/sign-in", "/sign-up", "/forgot-password", "/projects"];

function isCrossGroupHref(href: string): boolean {
  return CROSS_GROUP_PREFIXES.some((prefix) => href === prefix || href.startsWith(`${prefix}/`));
}

export function SiteFooter({ locale }: SiteFooterProps) {
  const dict = getDictionary(locale);

  return (
    <footer className="border-t-2 border-border bg-paper-deep text-ink">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="flex flex-col items-start gap-4 lg:col-span-5">
            <BrandWordmark tone="dark" size="sm" label={dict.common.brand} />
            <p className="m-0 max-w-md text-small leading-relaxed text-ink">
              {dict.common.browserScopeNote}
            </p>
          </div>

          <nav
            aria-label={dict.nav.footerLabel}
            className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7"
          >
            {dict.nav.footerGroups.map((group) => (
              <div key={group.title} className="flex flex-col gap-3">
                <h2 className="m-0 border-b border-border pb-2 text-small font-bold text-ink">
                  {group.title}
                </h2>
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {group.links.map((link) => {
                    const href = localizePath(locale, link.href);
                    const classes =
                      "mj-focus-ring inline-flex min-h-11 items-center text-small font-medium text-ink underline-offset-4 hover:text-iris hover:underline";
                    return (
                      <li key={link.href}>
                        {isCrossGroupHref(link.href) ? (
                          <a href={href} className={classes}>
                            {link.label}
                          </a>
                        ) : (
                          <Link href={href} className={classes}>
                            {link.label}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-border pt-6 text-small font-medium text-ink">
          <p className="m-0">{formatCopyright(dict.common.copyrightTemplate)}</p>
          <ConsentPreferencesButton locale={locale} />
        </div>
      </div>
    </footer>
  );
}
