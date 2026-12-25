"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import type { Locale } from "../../../lib/locale";
import { ActiveNavLink } from "./active-nav-link";
import { LocaleSwitcher } from "./locale-switcher";

export interface NavLinkItem {
  readonly href: string;
  readonly label: string;
  readonly externalGroup?: boolean;
}

export interface MobileNavDrawerProps {
  readonly locale: Locale;
  readonly menuLabel: string;
  readonly closeLabel: string;
  readonly navLabel: string;
  readonly switchLocaleLabel: string;
  readonly switchLocaleShort: string;
  readonly links: readonly NavLinkItem[];
  readonly accountLinks: readonly NavLinkItem[];
}

export function MobileNavDrawer({
  locale,
  menuLabel,
  closeLabel,
  navLabel,
  switchLocaleLabel,
  switchLocaleShort,
  links,
  accountLinks,
}: MobileNavDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <IconButton
        type="button"
        variant="secondary"
        label={menuLabel}
        icon={<Menu className="size-5" />}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <Sheet
        side="inline-end"
        open={open}
        onOpenChange={setOpen}
        title={navLabel}
        closeLabel={closeLabel}
      >
        <nav aria-label={navLabel} className="flex flex-col gap-6">
          <ul className="m-0 flex list-none flex-col border-t-2 border-border-subtle p-0">
            {links.map((item) => (
              <li key={item.href} className="border-b border-border-subtle">
                <ActiveNavLink
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="mj-focus-ring flex min-h-11 items-center py-2 text-base font-semibold text-ink hover:text-iris"
                  activeClassName="text-iris underline decoration-2 underline-offset-4"
                >
                  {item.label}
                </ActiveNavLink>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3">
            <LocaleSwitcher
              locale={locale}
              label={switchLocaleLabel}
              shortLabel={switchLocaleShort}
              className="w-full justify-center"
            />
            {accountLinks.map((item, index) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={
                  index === 0
                    ? "mj-focus-ring inline-flex min-h-11 w-full items-center justify-center border-2 border-border bg-iris px-4 text-base font-semibold text-on-iris hover:bg-iris-pressed"
                    : "mj-focus-ring inline-flex min-h-11 w-full items-center justify-center border-2 border-border bg-paper-raised px-4 text-base font-semibold text-ink hover:bg-paper-deep"
                }
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>
      </Sheet>
    </div>
  );
}
