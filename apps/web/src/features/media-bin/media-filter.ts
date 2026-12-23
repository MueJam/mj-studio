import type { BinSortKey } from "../projects/project-model";
import type { StudioMediaBinItem } from "../viewport/types";

export function filterAndSortMedia(
  items: readonly StudioMediaBinItem[],
  filterText: string,
  sortKey: BinSortKey,
): StudioMediaBinItem[] {
  const query = filterText.trim().toLowerCase();
  const filtered =
    query.length === 0
      ? [...items]
      : items.filter((item) => item.title.toLowerCase().includes(query));
  if (sortKey === "name") {
    return filtered.sort((a, b) => a.title.localeCompare(b.title));
  }
  if (sortKey === "duration") {
    return filtered.sort((a, b) => b.durationFlicks - a.durationFlicks);
  }
  return filtered;
}
