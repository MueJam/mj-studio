import { Card, CardHeader, PageHeader, Spinner } from "@muejam/ui";
import { Suspense } from "react";
import "../features/app/app-pages.css";
import { BrandKitsPage, SettingsPage } from "../features/app/account-pages";
import { AppShell } from "../features/app/app-shell";
import { BillingPage } from "../features/app/billing-pages";
import { ProjectsPage } from "../features/app/projects-pages";
import { LocaleProvider, parseLocalePath } from "../features/i18n";
import { EXACT_ROUTES, renderDynamicRoute } from "./app-lazy-routes";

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
    href: "/tools",
    title: "AI Tools",
    body: "Launch all 11 studio-ready tools with credit tracking.",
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
    href: "/youtube",
    title: "YouTube",
    body: "Connect channels and track upload jobs.",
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
        description="Manage projects, AI tools, brand kits, billing and security settings in one place."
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

function renderAppPage(pathname: string): React.JSX.Element {
  const exact = EXACT_ROUTES[pathname];
  if (exact !== undefined) return exact();
  const dynamic = renderDynamicRoute(pathname);
  if (dynamic !== null) return dynamic;
  const prefix = PREFIX_ROUTES.find(([p]) => pathname === p || pathname.startsWith(`${p}/`));
  return prefix !== undefined ? prefix[1]() : <AccountOverviewPage />;
}

export interface AppRootProps {
  readonly initialPathname?: string;
}

export function AppRoot({ initialPathname }: AppRootProps = {}) {
  const rawPathname =
    initialPathname ?? (typeof window === "undefined" ? "/auth" : window.location.pathname);
  const parsed = parseLocalePath(rawPathname);

  return (
    <LocaleProvider locale={parsed.locale}>
      <AppShell pathname={parsed.pathname}>
        <Suspense fallback={<Spinner />}>{renderAppPage(parsed.pathname)}</Suspense>
      </AppShell>
    </LocaleProvider>
  );
}
