import "../features/app/app-pages.css";
import { BrandKitsPage, SettingsPage } from "../features/app/account-pages";
import { AppShell } from "../features/app/app-shell";
import { BillingPage, BillingReturnPage } from "../features/app/billing-pages";
import { RecipeDetailPage, ResetPasswordPage, VerifyOtpPage } from "../features/app/extra-pages";
import { NewProjectPage, ProjectsPage } from "../features/app/projects-pages";

const EXACT_ROUTES: Readonly<Record<string, () => React.JSX.Element>> = {
  "/projects/new": () => <NewProjectPage />,
  "/billing/success": () => <BillingReturnPage outcome="success" />,
  "/billing/cancel": () => <BillingReturnPage outcome="cancel" />,
  "/auth/reset-password": () => <ResetPasswordPage />,
  "/auth/verify-otp": () => <VerifyOtpPage />,
};

const PREFIX_ROUTES: ReadonlyArray<readonly [string, () => React.JSX.Element]> = [
  ["/projects", () => <ProjectsPage />],
  ["/brand-kits", () => <BrandKitsPage />],
  ["/billing", () => <BillingPage />],
  ["/settings", () => <SettingsPage />],
];

function AccountOverviewPage() {
  return (
    <section className="mjs-app__card">
      <h1>Account</h1>
      <p className="mjs-app__muted">
        Manage your projects, brand kits, billing, and security settings.
      </p>
      <div className="mjs-app__row">
        <a href="/projects" className="btn btn--primary">
          Projects
        </a>
        <a href="/brand-kits" className="btn btn--secondary">
          Brand Kits
        </a>
        <a href="/billing" className="btn btn--secondary">
          Billing
        </a>
        <a href="/settings" className="btn btn--secondary">
          Settings
        </a>
      </div>
    </section>
  );
}

function renderAppPage(pathname: string) {
  const exact = EXACT_ROUTES[pathname];
  if (exact !== undefined) return exact();
  if (pathname.startsWith("/r/")) {
    return <RecipeDetailPage slug={pathname.slice(3).split("/")[0] ?? ""} />;
  }
  const prefix = PREFIX_ROUTES.find(([p]) => pathname === p || pathname.startsWith(`${p}/`));
  return prefix !== undefined ? prefix[1]() : <AccountOverviewPage />;
}

export function AppRoot() {
  const pathname = typeof window === "undefined" ? "/auth" : window.location.pathname;
  return <AppShell pathname={pathname}>{renderAppPage(pathname)}</AppShell>;
}
