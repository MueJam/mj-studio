import { getDictionary } from "../../../lib/i18n";
import { LOCALE_COOKIE, type Locale, localizePath, parseLocalePath } from "../../../lib/locale";
import type { ShellCopy } from "./shell-copy";
import type { ResolvedWorkspaceNavItem } from "./workspace-nav";

export interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly run: () => void | Promise<void>;
}

export function buildPaletteCommands(params: {
  readonly locale: Locale;
  readonly pathname: string;
  readonly navItems: readonly ResolvedWorkspaceNavItem[];
  readonly shellCopy: ShellCopy;
  readonly busyLogout: boolean;
  readonly onLogout: () => Promise<void>;
}): readonly PaletteCommand[] {
  const dict = getDictionary(params.locale);
  const otherLocale: Locale = params.locale === "ar" ? "en" : "ar";
  const switchHref = localizePath(otherLocale, parseLocalePath(params.pathname).pathname);
  return [
    ...params.navItems.map((item) => ({
      id: `nav-${item.id}`,
      label: item.label,
      group: params.shellCopy.commandGroupNav,
      run: () => window.location.assign(item.href),
    })),
    {
      id: "action-studio",
      label: dict.common.openStudio,
      group: params.shellCopy.commandGroupActions,
      run: () => window.location.assign(`/${params.locale}/studio`),
    },
    {
      id: "action-locale",
      label: dict.common.switchLocaleLabel,
      group: params.shellCopy.commandGroupActions,
      run: () => {
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        // biome-ignore lint/suspicious/noDocumentCookie: Locale preference cookie drives root / 307 redirect.
        document.cookie = `${LOCALE_COOKIE}=${otherLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
        window.location.assign(`${switchHref}${window.location.search}${window.location.hash}`);
      },
    },
    {
      id: "action-logout",
      label: params.busyLogout ? params.shellCopy.signOutBusy : dict.workspace.signOutLabel,
      group: params.shellCopy.commandGroupActions,
      run: params.onLogout,
    },
  ];
}
