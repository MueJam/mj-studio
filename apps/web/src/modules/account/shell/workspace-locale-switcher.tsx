"use client";

import { Globe } from "lucide-react";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";
import { cx } from "../../../lib/cx";
import { LOCALE_COOKIE, type Locale, localizePath, parseLocalePath } from "../../../lib/locale";

export interface WorkspaceLocaleSwitcherProps {
  readonly locale: Locale;
  readonly label: string;
  readonly shortLabel: string;
  readonly className?: string;
}

export function WorkspaceLocaleSwitcher({
  locale,
  label,
  shortLabel,
  className,
}: WorkspaceLocaleSwitcherProps) {
  const pathname = usePathname() ?? `/${locale}/projects`;
  const otherLocale: Locale = locale === "ar" ? "en" : "ar";
  const barePath = parseLocalePath(pathname).pathname;
  const targetHref = localizePath(otherLocale, barePath);

  function handleSwitch(event: MouseEvent<HTMLAnchorElement>): void {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // biome-ignore lint/suspicious/noDocumentCookie: Locale preference cookie drives root / 307 redirect.
    document.cookie = `${LOCALE_COOKIE}=${otherLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    const { search, hash } = window.location;
    if (search.length > 0 || hash.length > 0) {
      event.preventDefault();
      window.location.assign(`${targetHref}${search}${hash}`);
    }
  }

  return (
    <a
      href={targetHref}
      hrefLang={otherLocale}
      lang={otherLocale}
      aria-label={`${shortLabel} — ${label}`}
      data-testid="workspace-locale-switcher"
      onClick={handleSwitch}
      className={cx(
        "mj-focus-ring inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-2 border-border bg-paper-raised px-3 text-small font-semibold text-ink transition-colors duration-150 hover:bg-paper-deep motion-reduce:transition-none",
        className,
      )}
    >
      <Globe aria-hidden="true" className="size-4 shrink-0" />
      <span>{shortLabel}</span>
    </a>
  );
}
