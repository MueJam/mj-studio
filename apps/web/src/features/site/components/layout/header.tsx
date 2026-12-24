import { Logo } from "@muejam/ui";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { useSession } from "../../../auth/auth-client";
import { NAV_LINKS } from "../../data/site";
import { cx } from "../../lib/cx";
import MobileNav from "./mobile-nav";

export interface HeaderProps {
  readonly path?: string;
}

export function Header({ path: rawPath = "/" }: HeaderProps) {
  const path = rawPath.replace(/\/+$/, "") || "/";
  const { data: session } = useSession();
  const signedIn = session?.user !== undefined;
  const ctaHref = signedIn ? "/studio" : "/sign-up";
  const ctaLabel = signedIn ? "Open Studio" : "Create account";
  const isActive = (href: string): boolean => {
    if (href.startsWith("/#")) return false;
    return path === href || path.startsWith(`${href}/`);
  };

  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const openBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onScroll = (): void => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const closeMenu = (): void => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  };

  const handleClosed = (): void => {
    document.body.classList.remove("no-scroll");
    setMenuOpen(false);
    openBtnRef.current?.focus();
  };

  const openMenu = (): void => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.body.classList.add("no-scroll");
    setMenuOpen(true);
    requestAnimationFrame(() => {
      dialog.querySelector<HTMLButtonElement>("[data-nav-close]")?.focus();
    });
  };

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) closeMenu();
  };

  return (
    <header className={cx(["site-header", { "is-scrolled": scrolled }])} data-site-header>
      <div className="container site-header__inner">
        <Logo />

        <nav className="site-nav" aria-label="Primary">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={cx(["site-nav__link", { "is-active": isActive(link.href) }])}
              aria-current={isActive(link.href) ? "page" : undefined}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="site-header__actions">
          {!signedIn && (
            <a className="site-header__signin" href="/sign-in">
              Sign in
            </a>
          )}
          <a className="btn btn--primary btn--sm site-header__cta" href={ctaHref}>
            {ctaLabel}
          </a>
          <button
            ref={openBtnRef}
            className="nav-toggle"
            type="button"
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-controls="mobile-nav"
            aria-expanded={menuOpen}
            data-nav-open=""
            onClick={openMenu}
          >
            <span className="nav-toggle__line" />
            <span className="nav-toggle__line" />
          </button>
        </div>
      </div>

      <MobileNav
        dialogRef={dialogRef}
        ctaHref={ctaHref}
        ctaLabel={ctaLabel}
        signedIn={signedIn}
        isActive={isActive}
        onClose={closeMenu}
        onClosed={handleClosed}
        onDialogClick={handleDialogClick}
      />
    </header>
  );
}

export default Header;
