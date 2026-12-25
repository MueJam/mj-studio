import { describe, expect, it } from "vitest";
import { getShellCopy } from "../../src/modules/account/shell/shell-copy";
import {
  getVisibleWorkspaceNav,
  isNavItemActive,
  resolveBreadcrumbs,
  WORKSPACE_NAV_MANIFEST,
} from "../../src/modules/account/shell/workspace-nav";

describe("T-064 workspace nav manifest, active matching & AR/EN copy parity", () => {
  it("declares full route manifest while exposing only implemented routes", () => {
    const ids = WORKSPACE_NAV_MANIFEST.map((entry) => entry.id);
    expect(ids).toEqual([
      "projects",
      "tools",
      "brand-kits",
      "youtube",
      "billing",
      "settings",
      "admin",
    ]);

    const visibleEn = getVisibleWorkspaceNav("en", getShellCopy("en"));
    expect(visibleEn.map((item) => item.id)).toEqual([
      "projects",
      "brand-kits",
      "youtube",
      "billing",
      "settings",
    ]);
    expect(visibleEn[0]?.href).toBe("/en/projects");
    expect(visibleEn[1]?.href).toBe("/en/brand-kits");
    expect(visibleEn[2]?.href).toBe("/en/youtube");
    expect(visibleEn[3]?.href).toBe("/en/billing");
    expect(visibleEn[4]?.href).toBe("/en/settings");

    const visibleAdminEn = getVisibleWorkspaceNav("en", getShellCopy("en"), { isAdminMfa: true });
    expect(visibleAdminEn.map((item) => item.id)).toEqual([
      "projects",
      "brand-kits",
      "youtube",
      "billing",
      "settings",
      "admin",
    ]);
    expect(visibleAdminEn[5]?.href).toBe("/en/admin");

    const visibleNoAdminEn = getVisibleWorkspaceNav("en", getShellCopy("en"), {
      isAdminMfa: false,
    });
    expect(visibleNoAdminEn.some((item) => item.id === "admin")).toBe(false);

    const visibleAr = getVisibleWorkspaceNav("ar", getShellCopy("ar"));
    expect(visibleAr[0]?.href).toBe("/ar/projects");
    expect(visibleAr[0]?.label).toBe("المشاريع");
  });

  it("matches active routes strictly on path-segment boundaries", () => {
    expect(isNavItemActive("/en/projects", "/en/projects")).toBe(true);
    expect(isNavItemActive("/en/projects/123", "/en/projects")).toBe(true);
    expect(isNavItemActive("/en/projects?tab=1", "/en/projects")).toBe(true);
    expect(isNavItemActive("/en/projects-archive", "/en/projects")).toBe(false);
    expect(isNavItemActive("/ar/tools", "/ar/projects")).toBe(false);
    expect(isNavItemActive("/en/settings/profile", "/en/settings")).toBe(true);
    expect(isNavItemActive("/en/settings/security", "/en/settings")).toBe(true);
    expect(isNavItemActive("/en/settings/billing", "/en/settings")).toBe(true);
  });

  it("has complete EN/AR key parity and localized breadcrumbs", () => {
    const en = getShellCopy("en");
    const ar = getShellCopy("ar");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(ar[key].trim().length, `ar.${key}`).toBeGreaterThan(0);
      expect(en[key].trim().length, `en.${key}`).toBeGreaterThan(0);
    }

    const crumbs = resolveBreadcrumbs("/ar/projects", "ar", ar);
    expect(crumbs).toHaveLength(2);
    expect(crumbs[1]?.label).toBe("المشاريع");
  });
});
