import { Icon, Logo } from "@muejam/ui";
import type { MouseEvent, RefObject } from "react";
import { NAV_LINKS } from "../../data/site";
import { cx } from "../../lib/cx";
import { trapFocus } from "./header-focus";

interface MobileNavProps {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly ctaHref: string;
  readonly ctaLabel: string;
  readonly signedIn: boolean;
  readonly isActive: (href: string) => boolean;
  readonly onClose: () => void;
  readonly onClosed: () => void;
  readonly onDialogClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

export default function MobileNav({
  dialogRef,
  ctaHref,
  ctaLabel,
  signedIn,
  isActive,
  onClose,
  onClosed,
  onDialogClick,
}: MobileNavProps) {
  return (
    <dialog
      ref={dialogRef}
      id="mobile-nav"
      className="mobile-nav"
      aria-labelledby="mobile-nav-title"
      onClose={onClosed}
      onClick={onDialogClick}
      onKeyDown={trapFocus}
    >
      <div className="mobile-nav__inner">
        <div className="mobile-nav__top">
          <Logo />
          <button
            className="mobile-nav__close"
            type="button"
            aria-label="Close menu"
            data-nav-close=""
            onClick={onClose}
          >
            <Icon name="close" size={22} />
          </button>
        </div>

        <nav className="mobile-nav__links" aria-label="Mobile primary">
          <span id="mobile-nav-title" className="mobile-nav__title">
            Where to?
          </span>
          {NAV_LINKS.map((link, index) => (
            <a
              key={link.href}
              href={link.href}
              className={cx(["mobile-nav__link", { "is-active": isActive(link.href) }])}
              aria-current={isActive(link.href) ? "page" : undefined}
              data-index={index}
              onClick={onClose}
            >
              <span>{link.label}</span>
              <Icon name="arrow-up-right" size={22} />
            </a>
          ))}
        </nav>

        <div className="mobile-nav__footer">
          <a className="btn btn--primary btn--lg btn--block" href={ctaHref} onClick={onClose}>
            {ctaLabel}
          </a>
          {!signedIn ? (
            <a className="btn btn--secondary btn--block" href="/sign-in" onClick={onClose}>
              Sign in
            </a>
          ) : null}
          <p className="mobile-nav__note">
            Local-first browser editing. Your footage stays on your computer.
          </p>
        </div>
      </div>
    </dialog>
  );
}
