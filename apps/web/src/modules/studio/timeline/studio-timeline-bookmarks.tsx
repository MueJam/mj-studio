"use client";

import { Bookmark } from "lucide-react";
import type { TimelineBookmark } from "../../../studio-runtime/timeline/types";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface StudioTimelineBookmarksProps {
  readonly bookmarks: readonly TimelineBookmark[];
  readonly onSeekFlicks: (flicks: number) => void;
}

export function StudioTimelineBookmarks({ bookmarks, onSeekFlicks }: StudioTimelineBookmarksProps) {
  const copy = useStudioCopy();
  if (bookmarks.length === 0) return null;

  return (
    <div
      className={styles.bookmarks}
      role="toolbar"
      aria-label={copy.timeline.bookmarksLabel}
      data-testid="timeline-bookmarks"
    >
      {bookmarks.map((bm) => (
        <button
          key={bm.id}
          type="button"
          className={styles.toolBtn}
          onClick={() => onSeekFlicks(bm.flicks)}
        >
          <Bookmark aria-hidden="true" className="size-3.5" />
          <span>{bm.label ?? bm.id}</span>
        </button>
      ))}
    </div>
  );
}
