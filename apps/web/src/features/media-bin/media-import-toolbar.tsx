import { useRef } from "react";
import type { BinSortKey } from "../projects/project-model";
import type { ImportTaskStatus } from "../studio/editor-store";
import { useStudioCopy } from "../studio/studio-copy";
import { ArrowUpDown, Upload } from "../studio/studio-icons";

export interface MediaImportToolbarProps {
  readonly sortKey: BinSortKey;
  readonly imports: readonly ImportTaskStatus[];
  readonly onSortKey: (value: BinSortKey) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
}

export default function MediaImportToolbar({
  sortKey,
  imports,
  onSortKey,
  onImportFiles,
}: MediaImportToolbarProps) {
  const copy = useStudioCopy();
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="studio-media-tools">
      <div className="studio-media-tools__row">
        <button
          type="button"
          className="studio-media-tools__import"
          data-testid="media-import-button"
          onClick={() => inputRef.current?.click()}
        >
          <Upload />
          <span>{copy.importMedia}</span>
        </button>
        <input
          ref={inputRef}
          className="visually-hidden"
          data-testid="media-import-input"
          type="file"
          accept="video/*,audio/*,image/*,.mp4,.webm,.mov,.m4v,.mkv,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.png,.jpg,.jpeg,.webp,.gif,.avif"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length > 0) onImportFiles(files);
            event.target.value = "";
          }}
        />
        <label className="studio-media-tools__sort">
          <span className="visually-hidden">Sort media</span>
          <ArrowUpDown aria-hidden="true" />
          <select
            className="studio-media-tools__select"
            name="media-sort"
            aria-label="Sort media"
            value={sortKey}
            onChange={(event) => onSortKey(event.target.value as BinSortKey)}
          >
            <option value="recent">{copy.sortRecent}</option>
            <option value="name">{copy.sortName}</option>
            <option value="duration">{copy.sortDuration}</option>
          </select>
        </label>
      </div>

      {imports.length > 0 && (
        <ul className="studio-media-imports" aria-label="Media import status" aria-live="polite">
          {imports.map((task) => (
            <li key={task.id} data-state={task.state} className="studio-media-imports__item">
              <span>{task.fileName}</span>
              <span>
                {task.state === "queued"
                  ? "Queued"
                  : task.state === "ingesting"
                    ? "Importing…"
                    : task.state === "done"
                      ? "Ready"
                      : (task.message ?? "Import failed")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
