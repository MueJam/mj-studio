import type { ReactNode } from "react";
import { hardNavigate } from "../../routes/hard-navigation";

const NAV_ITEMS = [
  { href: "/projects", label: "Projects" },
  { href: "/brand-kits", label: "Brand Kits" },
  { href: "/billing", label: "Billing" },
  { href: "/recipes", label: "Recipes" },
  { href: "/settings", label: "Settings" },
] as const;

export interface AppShellProps {
  readonly pathname: string;
  readonly children: ReactNode;
}

export function AppShell({ pathname, children }: AppShellProps) {
  return (
    <div className="mjs-app">
      <header className="mjs-app__nav">
        <a href="/" className="mjs-app__brand">
          <strong>Muejam Studio</strong>
        </a>
        <nav className="mjs-app__links" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={pathname.startsWith(item.href) ? "page" : undefined}
            >
              {item.label}
            </a>
          ))}
          <button
            type="button"
            className="btn btn--primary"
            data-testid="go-studio"
            onClick={() => hardNavigate("/studio")}
          >
            Open Studio
          </button>
        </nav>
      </header>
      <main className="mjs-app__main" data-document="app" data-pathname={pathname}>
        {children}
      </main>
    </div>
  );
}
