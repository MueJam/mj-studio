import type { BreadcrumbItem } from "../../../components/patterns/breadcrumbs";
import { getDictionary, type Locale } from "../../../lib/i18n";
import type { ShellCopy } from "./shell-copy";

export type WorkspaceNavId =
  | "projects"
  | "tools"
  | "brand-kits"
  | "youtube"
  | "billing"
  | "settings"
  | "admin";

export interface WorkspaceNavEntry {
  readonly id: WorkspaceNavId;
  readonly path: string;
  readonly implemented: boolean;
  readonly requiresAdminMfa?: boolean;
}

export interface ResolvedWorkspaceNavItem {
  readonly id: WorkspaceNavId;
  readonly href: string;
  readonly label: string;
  readonly requiresAdminMfa: boolean;
}

/**
 * Single data-driven workspace navigation manifest aligned with `src/lib/seo/routes.ts`.
 * Future tasks (`T-065..T-068`) flip `implemented: true` in one line without adding dead links.
 */
export const WORKSPACE_NAV_MANIFEST: readonly WorkspaceNavEntry[] = Object.freeze([
  { id: "projects", path: "/projects", implemented: true },
  { id: "tools", path: "/tools", implemented: false },
  { id: "brand-kits", path: "/brand-kits", implemented: true },
  { id: "youtube", path: "/youtube", implemented: true },
  { id: "billing", path: "/billing", implemented: false },
  { id: "settings", path: "/settings", implemented: true },
  { id: "admin", path: "/admin", implemented: false, requiresAdminMfa: true },
]);

function labelForNavId(id: WorkspaceNavId, locale: Locale, shellCopy: ShellCopy): string {
  const dict = getDictionary(locale);
  switch (id) {
    case "projects":
      return dict.workspace.projectsTitle;
    case "brand-kits":
      return dict.workspace.brandKitsTitle;
    case "billing":
      return dict.workspace.billingTitle;
    case "settings":
      return locale === "ar" ? "الإعدادات" : "Settings";
    case "tools":
      return shellCopy.navTools;
    case "youtube":
      return shellCopy.navYoutube;
    case "admin":
      return dict.seo.adminTitle;
  }
}

export function getVisibleWorkspaceNav(
  locale: Locale,
  shellCopy: ShellCopy,
  options: { readonly isAdminMfa?: boolean } = {},
): readonly ResolvedWorkspaceNavItem[] {
  const allowAdmin = options.isAdminMfa === true;
  return WORKSPACE_NAV_MANIFEST.filter(
    (entry) => entry.implemented && (!entry.requiresAdminMfa || allowAdmin),
  ).map((entry) => ({
    id: entry.id,
    href: `/${locale}${entry.path}`,
    label: labelForNavId(entry.id, locale, shellCopy),
    requiresAdminMfa: entry.requiresAdminMfa === true,
  }));
}

/** Matches exact route or nested path segment (`/en/projects` matches `/en/projects/123`, not `/en/projects-archive`). */
export function isNavItemActive(pathname: string, href: string): boolean {
  const cleanPath = pathname.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") || "/";
  const cleanHref = href.replace(/\/+$/, "") || "/";
  return cleanPath === cleanHref || cleanPath.startsWith(`${cleanHref}/`);
}

export function resolveBreadcrumbs(
  pathname: string,
  locale: Locale,
  shellCopy: ShellCopy,
): readonly BreadcrumbItem[] {
  const workspaceLabel = getDictionary(locale).seo.workspaceTitle;
  const visible = getVisibleWorkspaceNav(locale, shellCopy, { isAdminMfa: true });
  const matched = visible.find((item) => isNavItemActive(pathname, item.href));
  if (matched === undefined) {
    return [{ label: workspaceLabel }];
  }
  return [{ label: workspaceLabel, href: `/${locale}/projects` }, { label: matched.label }];
}
