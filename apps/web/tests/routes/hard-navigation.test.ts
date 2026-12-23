import { describe, expect, it, vi } from "vitest";
import {
  assertSafeInternalPath,
  hardNavigate,
  isCrossDocumentNavigation,
  navigateRoute,
  resolveDocumentKind,
} from "../../src/routes/hard-navigation";

function createNavigationEnv() {
  return {
    assign: vi.fn<(url: string) => void>(),
    pushState: vi.fn<(state: unknown, title: string, url: string) => void>(),
    replaceState: vi.fn<(state: unknown, title: string, url: string) => void>(),
  };
}

describe("hard navigation across COOP documents", () => {
  it("classifies route families and cross-document boundaries", () => {
    expect(resolveDocumentKind("/studio/a")).toBe("studio");
    expect(resolveDocumentKind("/auth/login")).toBe("app");
    expect(resolveDocumentKind("/billing")).toBe("app");
    expect(resolveDocumentKind("/other")).toBeNull();
    expect(isCrossDocumentNavigation("/auth/login", "/studio")).toBe(true);
    expect(isCrossDocumentNavigation("/studio/a", "/billing/checkout")).toBe(true);
    expect(isCrossDocumentNavigation("/studio/a", "/studio/b")).toBe(false);
    expect(isCrossDocumentNavigation("/other", "/studio")).toBe(true);
  });

  it("always uses window.location.assign across boundaries and never pushState or replaceState", () => {
    const env = createNavigationEnv();
    expect(navigateRoute("/auth/login", "/studio", env)).toBe("hard");
    expect(navigateRoute("/studio/a", "/billing/checkout", env)).toBe("hard");
    expect(navigateRoute("/billing", "/studio/projects?x=1#top", env)).toBe("hard");
    expect(env.assign.mock.calls).toEqual([
      ["/studio"],
      ["/billing/checkout"],
      ["/studio/projects?x=1#top"],
    ]);
    expect(env.pushState).not.toHaveBeenCalled();
    expect(env.replaceState).not.toHaveBeenCalled();
  });

  it("only soft-navigates within the same document family", () => {
    const env = createNavigationEnv();
    expect(navigateRoute("/studio/a", "/studio/b?tab=media", env)).toBe("soft");
    expect(env.pushState).toHaveBeenCalledWith(null, "", "/studio/b?tab=media");
    expect(env.assign).not.toHaveBeenCalled();
  });

  it("uses global window.location.assign when no environment is injected", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    try {
      hardNavigate("/studio/from-global");
      expect(assign).toHaveBeenCalledWith("/studio/from-global");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects unsafe or open-redirect targets while accepting same-origin paths with query/hash", () => {
    expect(assertSafeInternalPath("/studio/a?b=1#c")).toBe("/studio/a?b=1#c");
    for (const unsafe of [
      "https://evil.example/studio",
      "//evil.example/studio",
      "/\\evil.example",
      "javascript:alert(1)",
      "studio/no-slash",
      "/studio/%2f..%2fadmin",
      "/studio/\u0000",
      "/studio/\nnext",
    ]) {
      expect(() => assertSafeInternalPath(unsafe), unsafe).toThrow();
    }
    const env = createNavigationEnv();
    expect(() => navigateRoute("/auth", "//evil.example", env)).toThrow();
    expect(env.assign).not.toHaveBeenCalled();
    expect(env.pushState).not.toHaveBeenCalled();
  });
});
