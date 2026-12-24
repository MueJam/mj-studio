import { Card, CardHeader, PageHeader } from "@muejam/ui";
import "../features/app/app-pages.css";
import { BrandKitsPage, SettingsPage } from "../features/app/account-pages";
import { AppShell } from "../features/app/app-shell";
import { BillingPage, BillingReturnPage } from "../features/app/billing-pages";
import { RecipeDetailPage, ResetPasswordPage, VerifyEmailPage } from "../features/app/extra-pages";
import { NewProjectPage, ProjectsPage } from "../features/app/projects-pages";

const EXACT_ROUTES: Readonly<Record<string, () => React.JSX.Element>> = {
  "/projects/new": () => <NewProjectPage />,
  "/billing/success": () => <BillingReturnPage outcome="success" />,
  "/billing/cancel": () => <BillingReturnPage outcome="cancel" />,
  "/auth/reset-password": () => <ResetPasswordPage />,
  "/auth/verify-email": () => <VerifyEmailPage />,
};

const PREFIX_ROUTES: ReadonlyArray<readonly [string, () => React.JSX.Element]> = [
  ["/projects", () => <ProjectsPage />],
  ["/brand-kits", () => <BrandKitsPage />],
  ["/billing", () => <BillingPage />],
  ["/settings", () => <SettingsPage />],
];

const OVERVIEW_LINKS = [
  {
    href: "/projects",
    title: "Projects",
    body: "Create a project, import footage and open it in Studio.",
  },
  {
    href: "/brand-kits",
    title: "Brand Kits",
    body: "Keep fonts, palette and caption presets for each client.",
  },
  {
    href: "/billing",
    title: "Billing & credits",
    body: "Review your plan, credit balance, ledger and Paymob checkout.",
  },
  {
    href: "/settings",
    title: "Settings",
    body: "Update your display name and password.",
  },
] as const;

function AccountOverviewPage() {
  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Your workspace"
        description="Manage projects, brand kits, billing and security settings in one place."
      />
      <div className="mjs-app__grid">
        {OVERVIEW_LINKS.map((item) => (
          <Card key={item.href}>
            <CardHeader title={item.title} description={item.body} />
            <div className="mjs-app__row">
              <a className="btn btn--secondary btn--sm" href={item.href}>
                Open {item.title}
              </a>
            </div>
          </Card>
        ))}
      </div>
    </>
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
