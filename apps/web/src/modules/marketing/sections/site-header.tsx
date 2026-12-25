import Link from "next/link";
import { BrandLockup } from "../../../components/brand";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ActiveNavLink } from "./active-nav-link";
import { LocaleSwitcher } from "./locale-switcher";
import { MobileNavDrawer, type NavLinkItem } from "./mobile-nav-drawer";

export interface SiteHeaderProps {
  readonly locale: Locale;
}

export function SiteHeader({ locale }: SiteHeaderProps) {
  const dict = getDictionary(locale);
  const isArabic = locale === "ar";

  const primaryLinks: readonly NavLinkItem[] = [
    { href: localizePath(locale, "/edit"), label: dict.nav.edit },
    { href: localizePath(locale, "/for-agencies"), label: dict.nav.agencies },
    { href: localizePath(locale, "/recipes"), label: dict.nav.recipes },
    { href: localizePath(locale, "/pricing"), label: dict.nav.pricing },
    { href: localizePath(locale, "/docs"), label: dict.nav.docs },
    { href: localizePath(locale, "/about"), label: dict.nav.about },
  ];

  const accountLinks: readonly NavLinkItem[] = [
    { href: localizePath(locale, "/studio"), label: dict.common.openStudio, externalGroup: true },
    { href: localizePath(locale, "/sign-in"), label: dict.nav.signIn, externalGroup: true },
  ];

  return (
    <header className="border-b-2 border-border bg-paper">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-2 sm:px-6 lg:px-8">
        <Link
          href={localizePath(locale, "/")}
          aria-label={dict.common.brand}
          className="mj-focus-ring inline-flex min-h-11 shrink-0 items-center py-1"
        >
          <BrandLockup variant="color" size="sm" />
        </Link>

        <nav aria-label={dict.nav.primaryLabel} className="hidden items-center gap-1 lg:flex">
          {primaryLinks.map((item) => (
            <ActiveNavLink
              key={item.href}
              href={item.href}
              className="mj-focus-ring inline-flex min-h-11 items-center whitespace-nowrap border-b-2 border-transparent px-3 text-small font-semibold text-ink transition-colors duration-150 hover:bg-paper-deep hover:text-iris motion-reduce:transition-none"
              activeClassName="border-iris text-iris"
            >
              {item.label}
            </ActiveNavLink>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-2 sm:flex">
            <LocaleSwitcher
              locale={locale}
              label={dict.common.switchLocaleLabel}
              shortLabel={dict.common.switchLocaleShort}
            />
            <a
              href={localizePath(locale, "/sign-in")}
              className="mj-focus-ring inline-flex min-h-11 items-center whitespace-nowrap border-2 border-border bg-paper px-4 text-small font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-paper motion-reduce:transition-none"
            >
              {dict.nav.signIn}
            </a>
          </div>
          <MobileNavDrawer
            locale={locale}
            menuLabel={isArabic ? "فتح القائمة" : "Open menu"}
            closeLabel={isArabic ? "إغلاق القائمة" : "Close menu"}
            navLabel={dict.nav.primaryLabel}
            switchLocaleLabel={dict.common.switchLocaleLabel}
            switchLocaleShort={dict.common.switchLocaleShort}
            links={primaryLinks}
            accountLinks={accountLinks}
          />
        </div>
      </div>
    </header>
  );
}
