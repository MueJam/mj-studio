export type MenuFocusPosition = "first" | "last" | "next" | "previous";

export const MENU_KEY_ACTIONS: Readonly<Record<string, MenuFocusPosition>> = {
  ArrowDown: "next",
  ArrowUp: "previous",
  Home: "first",
  End: "last",
};

export function resolveMenuTarget(
  position: MenuFocusPosition,
  enabledIndexes: readonly number[],
  activeIndex: number,
): number {
  if (enabledIndexes.length === 0) return -1;
  if (position === "first") return enabledIndexes[0] ?? -1;
  if (position === "last") return enabledIndexes[enabledIndexes.length - 1] ?? -1;
  const current = enabledIndexes.indexOf(activeIndex);
  const offset = position === "next" ? 1 : -1;
  return enabledIndexes[(current + offset + enabledIndexes.length) % enabledIndexes.length] ?? -1;
}
