import type { TimelineBookmark } from "./types";

export const BOOKMARK_COLORS: readonly string[] = [
  "#4300db",
  "#1f408a",
  "#d95d39",
  "#2f855a",
  "#b7791f",
  "#805ad5",
];

function hashId(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function bookmarkColorIndex(bookmark: Pick<TimelineBookmark, "id" | "colorIndex">): number {
  if (bookmark.colorIndex !== undefined) {
    return Math.abs(Math.trunc(bookmark.colorIndex)) % BOOKMARK_COLORS.length;
  }
  return hashId(bookmark.id) % BOOKMARK_COLORS.length;
}

export function bookmarkColorHex(bookmark: Pick<TimelineBookmark, "id" | "colorIndex">): string {
  return BOOKMARK_COLORS[bookmarkColorIndex(bookmark)] ?? "#4300db";
}

export function nextBookmarkColorIndex(bookmarks: readonly TimelineBookmark[]): number {
  const used = new Set(bookmarks.map((bookmark) => bookmarkColorIndex(bookmark)));
  for (let index = 0; index < BOOKMARK_COLORS.length; index += 1) {
    if (!used.has(index)) return index;
  }
  return bookmarks.length % BOOKMARK_COLORS.length;
}
