import { type HtmlDocument, resolveHtmlDocument } from "./dual-html-policy";

const NAVIGATION_ORIGIN = "https://muejam.invalid";
const MAX_PATH_LENGTH = 2_048;

export interface NavigationEnvironment {
  readonly assign?: (url: string) => void;
  readonly pushState?: (state: unknown, title: string, url: string) => void;
  readonly dispatchPopstate?: () => void;
}

export function resolveDocumentKind(pathname: string): HtmlDocument | null {
  const path = safePathname(pathname);
  return path === null ? null : (resolveHtmlDocument(path)?.document ?? null);
}

export function isCrossDocumentNavigation(fromPathname: string, toPathname: string): boolean {
  const fromKind = resolveDocumentKind(fromPathname);
  const toKind = resolveDocumentKind(toPathname);
  return fromKind === null || toKind === null || fromKind !== toKind;
}

export function assertSafeInternalPath(path: string): string {
  if (
    typeof path !== "string" ||
    path.length === 0 ||
    path.length > MAX_PATH_LENGTH ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    hasControlCharacter(path) ||
    hasUnsafePercentEncoding(path)
  ) {
    throw new Error("Navigation target must be a safe same-origin path.");
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    throw new Error("Navigation target contains malformed percent encoding.");
  }
  if (
    decoded.startsWith("//") ||
    decoded.includes("\\") ||
    hasControlCharacter(decoded) ||
    hasUnsafePercentEncoding(path)
  ) {
    throw new Error("Navigation target is not a safe same-origin path.");
  }
  const url = new URL(path, NAVIGATION_ORIGIN);
  if (url.origin !== NAVIGATION_ORIGIN) {
    throw new Error("Navigation target escaped the current origin.");
  }
  return path;
}

export function hardNavigate(path: string, env?: NavigationEnvironment): void {
  const safePath = assertSafeInternalPath(path);
  if (env?.assign !== undefined) {
    env.assign(safePath);
    return;
  }
  window.location.assign(safePath);
}

export function navigateRoute(
  fromPathname: string,
  toPathname: string,
  env: NavigationEnvironment = {},
): "hard" | "soft" {
  const safeTarget = assertSafeInternalPath(toPathname);
  const targetPathname = safePathname(safeTarget);
  if (targetPathname === null || isCrossDocumentNavigation(fromPathname, targetPathname)) {
    hardNavigate(safeTarget, env);
    return "hard";
  }
  if (env.pushState !== undefined) {
    env.pushState(null, "", safeTarget);
  } else {
    window.history.pushState(null, "", safeTarget);
  }
  env.dispatchPopstate?.();
  return "soft";
}

function safePathname(path: string): string | null {
  if (!path.startsWith("/")) return null;
  try {
    return new URL(path, NAVIGATION_ORIGIN).pathname;
  } catch {
    return null;
  }
}

function hasUnsafePercentEncoding(path: string): boolean {
  for (let index = 0; index < path.length; index++) {
    if (path.charCodeAt(index) !== 0x25) continue;
    const hex = path.slice(index + 1, index + 3);
    if (hex.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(hex)) return true;
    const code = Number.parseInt(hex, 16);
    if (code === 0x2f || code === 0x5c || code === 0x00 || code === 0x0a || code === 0x0d) {
      return true;
    }
    index += 2;
  }
  return false;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
