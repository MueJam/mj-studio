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
  const first = enabledIndexes[0] ?? -1;
  const last = enabledIndexes.at(-1) ?? -1;
  if (position === "first") return first;
  if (position === "last") return last;
  const current = enabledIndexes.indexOf(activeIndex);
  if (current === -1) return position === "next" ? first : last;
  const delta = position === "next" ? 1 : -1;
  const target = (current + delta + enabledIndexes.length) % enabledIndexes.length;
  return enabledIndexes[target] ?? -1;
}
