import { Icon, Logo } from "@muejam/ui";
import { useState } from "react";
import { signOut, useSession } from "../auth/auth-client";

const NAV_ITEMS = [
  { href: "/projects", label: "Projects" },
  { href: "/brand-kits", label: "Brand Kits" },
  { href: "/billing", label: "Billing" },
  { href: "/settings", label: "Settings" },
] as const;

export function AppHeader({ pathname }: { readonly pathname: string }) {
  const { data: session } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const email = session?.user.email ?? "";
  const name = session?.user.name ?? email;
  const initial = (name || "M").slice(0, 1).toUpperCase();

  async function handleSignOut(): Promise<void> {
    await signOut();
    window.location.assign("/");
  }

  return (
    <header className="site-header app-header" data-site-header>
      <div className="container app-header__inner">
        <Logo />
        <nav className="app-nav" aria-label="Workspace">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="app-nav__link"
              aria-current={pathname.startsWith(item.href) ? "page" : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="app-header__actions">
          <a className="btn btn--primary btn--sm" data-testid="go-studio" href="/studio">
            Open Studio
            <Icon name="arrow-right" size={16} />
          </a>
          <div className="app-account">
            <button
              type="button"
              className="app-account__trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span aria-hidden="true">{initial}</span>
            </button>
            {menuOpen ? (
              <div className="app-account__menu" role="menu">
                <p className="app-account__identity">
                  <strong>{name}</strong>
                  <span>{email}</span>
                </p>
                <a role="menuitem" href="/settings" onClick={() => setMenuOpen(false)}>
                  Settings
                </a>
                <a role="menuitem" href="/billing" onClick={() => setMenuOpen(false)}>
                  Billing
                </a>
                <button type="button" role="menuitem" onClick={() => void handleSignOut()}>
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
