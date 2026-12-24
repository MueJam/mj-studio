import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineDiffRow } from "./diff-types";

const MAX_VISIBLE_ROWS = 200;

export interface DiffRowListProps {
  readonly rows: readonly TimelineDiffRow[];
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly onSeekFlicks: (flicks: number) => void;
}

export function DiffRowList({ rows, fpsNum, fpsDen, onSeekFlicks }: DiffRowListProps) {
  if (rows.length === 0) {
    return <p className="studio__panel-note">No timeline operations in this bundle.</p>;
  }
  const visible = rows.slice(0, MAX_VISIBLE_ROWS);
  const overflow = rows.length - visible.length;
  return (
    <>
      <ul className="studio-diff__rows" data-testid="diff-row-list">
        {visible.map((row) => {
          const seekTo = row.afterRangeFlicks?.[0] ?? row.beforeRangeFlicks?.[0];
          const rangeText =
            seekTo !== undefined ? formatSmpteTimecode(seekTo, fpsNum, fpsDen) : row.kind;
          return (
            <li
              key={row.id}
              className="studio-diff__row"
              data-kind={row.kind}
              data-severity={row.severity}
            >
              <button
                type="button"
                className="studio-diff__row-btn"
                onClick={() => seekTo !== undefined && onSeekFlicks(seekTo)}
              >
                {row.summary}
              </button>
              <span className="studio-diff__badge">{rangeText}</span>
            </li>
          );
        })}
      </ul>
      {overflow > 0 ? <p className="studio__panel-note">…and {overflow} more operations.</p> : null}
    </>
  );
}
