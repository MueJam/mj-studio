import { describe, expect, it } from "vitest";
import { resolveStudioShortcut } from "../../../src/studio-runtime/stage/studio-keys";

describe("WCAG 2.1.4 studio keyboard shortcuts", () => {
  it("resolves Space, J, K, L when enabled on neutral focus targets", () => {
    expect(resolveStudioShortcut({ key: " " }, true)).toBe("toggle-play");
    expect(resolveStudioShortcut({ key: "Spacebar" }, true)).toBe("toggle-play");
    expect(resolveStudioShortcut({ key: "j" }, true)).toBe("back");
    expect(resolveStudioShortcut({ key: "J" }, true)).toBe("back");
    expect(resolveStudioShortcut({ key: "k" }, true)).toBe("pause");
    expect(resolveStudioShortcut({ key: "l" }, true)).toBe("forward");
  });

  it("disables shortcuts when toggled off or when modifiers are held", () => {
    expect(resolveStudioShortcut({ key: " " }, false)).toBeNull();
    expect(resolveStudioShortcut({ key: " ", ctrlKey: true }, true)).toBeNull();
    expect(resolveStudioShortcut({ key: "j", metaKey: true }, true)).toBeNull();
    expect(resolveStudioShortcut({ key: "l", altKey: true }, true)).toBeNull();
  });

  it("never fires inside form inputs or contenteditable elements", () => {
    expect(resolveStudioShortcut({ key: " ", target: { tagName: "INPUT" } }, true)).toBeNull();
    expect(resolveStudioShortcut({ key: "k", target: { tagName: "TEXTAREA" } }, true)).toBeNull();
    expect(resolveStudioShortcut({ key: "l", target: { tagName: "SELECT" } }, true)).toBeNull();
    expect(
      resolveStudioShortcut({ key: "j", target: { isContentEditable: true } }, true),
    ).toBeNull();
  });

  it("defers Space to controls with native Space activation", () => {
    const buttonTarget = {
      tagName: "DIV",
      closest: (selector: string) => selector.includes("button"),
    };
    expect(resolveStudioShortcut({ key: " ", target: buttonTarget }, true)).toBeNull();
    expect(resolveStudioShortcut({ key: "l", target: buttonTarget }, true)).toBe("forward");
  });
});
