import type { ReactNode } from "react";
import { AppHeader } from "./app-shell-header";
import { AuthRequired } from "./auth-required";

export interface AppShellProps {
  readonly pathname: string;
  readonly children: ReactNode;
}

export function AppShell({ pathname, children }: AppShellProps) {
  const isAuthPage = pathname.startsWith("/auth/");
  const isPublicRecipe = pathname.startsWith("/r/");
  const gated = !isAuthPage && !isPublicRecipe;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#app-main">
        Skip to content
      </a>
      <AppHeader pathname={pathname} />
      <main id="app-main" className="app-main" data-document="app" data-pathname={pathname}>
        <div className="container app-container">
          {gated ? <AuthRequired pathname={pathname}>{children}</AuthRequired> : children}
        </div>
      </main>
      <footer className="app-footer">
        <div className="container app-footer__inner">
          <p>© 2026 Muejam Studio</p>
          <nav aria-label="Footer">
            <a href="/">Home</a>
            <a href="/recipes">Recipes</a>
            <a href="/pricing">Pricing</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
