"use client";

import { usePathname } from "next/navigation";
import { cx } from "../../lib/cx";
import type { Locale } from "../../lib/locale";
import { getSettingsCopy } from "./settings-copy";

export function SettingsSubnav({ locale }: { readonly locale: Locale }) {
  const pathname = usePathname() ?? "";
  const copy = getSettingsCopy(locale);
  const items = [
    { href: `/${locale}/settings/profile`, label: copy.tabProfile },
    { href: `/${locale}/settings/security`, label: copy.tabSecurity },
    { href: `/${locale}/settings/billing`, label: copy.tabBilling },
  ];

  return (
    <nav
      aria-label={copy.subnavLabel}
      data-testid="settings-subnav"
      className="flex flex-wrap gap-2 border-b-2 border-border pb-3"
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <a
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "mj-focus-ring inline-flex min-h-11 items-center border-2 px-4 text-small font-semibold",
              active
                ? "border-iris bg-iris-soft text-iris"
                : "border-border bg-paper-raised text-ink hover:bg-paper-deep",
            )}
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}
