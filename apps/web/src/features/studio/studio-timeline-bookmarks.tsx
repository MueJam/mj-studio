import { formatSmpteTimecode } from "../timeline/time-format";
import { bookmarkColorIndex } from "../timeline/timeline-bookmarks";
import type { TimelineBookmark } from "../timeline/types";

export interface SiteStudioTimelineBookmarksProps {
  readonly bookmarks: readonly TimelineBookmark[];
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onRemoveBookmark: (bookmarkId: string) => void;
}

export function SiteStudioTimelineBookmarks({
  bookmarks,
  fpsNum,
  fpsDen,
  onSeekFlicks,
  onRemoveBookmark,
}: SiteStudioTimelineBookmarksProps) {
  if (bookmarks.length === 0) return null;
  const ordered = [...bookmarks].sort((a, b) => a.flicks - b.flicks || a.id.localeCompare(b.id));
  return (
    <ul
      className="studio__timeline-bookmarks"
      data-testid="timeline-bookmarks"
      aria-label="Timeline bookmarks"
    >
      {ordered.map((bookmark) => {
        const color = bookmarkColorIndex(bookmark);
        const label = bookmark.label ?? "Bookmark";
        const timecode = formatSmpteTimecode(bookmark.flicks, fpsNum, fpsDen);
        return (
          <li
            key={bookmark.id}
            className="studio-tl-bookmark"
            data-bookmark-id={bookmark.id}
            data-color={color}
          >
            <button
              type="button"
              className="studio-tl-bookmark__jump"
              aria-label={`Jump to bookmark ${label} at ${timecode}`}
              onClick={() => onSeekFlicks(bookmark.flicks)}
            >
              <span className="studio-tl-bookmark__dot" data-color={color} aria-hidden="true" />
              <span className="studio-tl-bookmark__label">{label}</span>
              <span className="studio-tl-bookmark__time">{timecode}</span>
            </button>
            <button
              type="button"
              className="studio-tl-bookmark__delete"
              data-testid={`bookmark-delete-${bookmark.id}`}
              aria-label={`Delete bookmark ${label} at ${timecode}`}
              onClick={() => onRemoveBookmark(bookmark.id)}
            >
              ×
            </button>
          </li>
        );
      })}
    </ul>
  );
}
