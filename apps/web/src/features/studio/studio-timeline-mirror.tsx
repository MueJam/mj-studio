import { formatSmpteTimecode } from "../timeline/time-format";
import type {
  TimelineBookmark,
  TimelineItemView,
  TimelineTrackView,
  TimelineViewModel,
} from "../timeline/types";

export interface SiteStudioTimelineMirrorProps {
  readonly model: TimelineViewModel;
  readonly bookmarks: readonly TimelineBookmark[];
  readonly selectedClipId: string | null;
  readonly onSelectClip: (clipId: string | null) => void;
}

function itemLabel(item: TimelineItemView): string {
  if (item.kind === "gap") return "Gap";
  return item.captionText ?? item.label;
}

function itemStatus(item: TimelineItemView, fpsNum: number, fpsDen: number): string {
  const start = formatSmpteTimecode(item.startFlicks, fpsNum, fpsDen);
  const end = formatSmpteTimecode(item.startFlicks + item.durationFlicks, fpsNum, fpsDen);
  return `${start}–${end}`;
}

function MirrorTrack(props: {
  readonly track: TimelineTrackView;
  readonly model: TimelineViewModel;
  readonly selectedClipId: string | null;
  readonly onSelectClip: (clipId: string | null) => void;
}) {
  const { track, model, selectedClipId, onSelectClip } = props;
  const states = [
    track.muted === true ? "muted" : null,
    track.locked === true ? "locked" : null,
    track.hidden === true ? "hidden" : null,
  ].filter((value): value is string => value !== null);
  return (
    <li
      className="studio-tl-mirror__track"
      data-track-id={track.trackId}
      data-track-kind={track.kind}
      data-hidden={track.hidden === true ? "true" : "false"}
    >
      <span className="studio-tl-mirror__track-label">
        {track.label} ({track.kind}
        {states.length > 0 ? `, ${states.join(", ")}` : ""})
      </span>
      <ul className="studio-tl-mirror__clips">
        {track.items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="studio-tl-mirror__clip"
              aria-pressed={selectedClipId === item.id}
              data-clip-id={item.id}
              onClick={() => onSelectClip(item.id)}
            >
              {itemLabel(item)} · {itemStatus(item, model.fpsNum, model.fpsDen)}
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * Accessible DOM mirror of the discrete timeline document + selection.
 * Never subscribes to rAF/SAB playhead; updates only on document/selection edits.
 */
export function SiteStudioTimelineMirror({
  model,
  bookmarks,
  selectedClipId,
  onSelectClip,
}: SiteStudioTimelineMirrorProps) {
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);
  return (
    <section
      className="studio-tl-mirror"
      aria-label="Timeline accessible mirror"
      data-testid="timeline-mirror"
      data-clip-count={clipCount}
      data-selected-clip-id={selectedClipId ?? ""}
    >
      <h3 className="studio-tl-mirror__heading">Timeline tracks</h3>
      <ul className="studio-tl-mirror__tracks">
        {model.tracks.map((track) => (
          <MirrorTrack
            key={track.trackId}
            track={track}
            model={model}
            selectedClipId={selectedClipId}
            onSelectClip={onSelectClip}
          />
        ))}
      </ul>
      {bookmarks.length > 0 ? (
        <ul className="studio-tl-mirror__bookmarks" aria-label="Timeline bookmarks">
          {bookmarks.map((bookmark) => (
            <li key={bookmark.id}>
              {bookmark.label ?? "Bookmark"} at{" "}
              {formatSmpteTimecode(bookmark.flicks, model.fpsNum, model.fpsDen)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
