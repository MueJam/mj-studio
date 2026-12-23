import { useRef } from "react";
import type { BinSortKey } from "../projects/project-model";
import type { ImportTaskStatus } from "../studio/editor-store";

export interface MediaImportToolbarProps {
  readonly filterText: string;
  readonly sortKey: BinSortKey;
  readonly imports: readonly ImportTaskStatus[];
  readonly onFilterText: (value: string) => void;
  readonly onSortKey: (value: BinSortKey) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
}

export default function MediaImportToolbar({
  filterText,
  sortKey,
  imports,
  onFilterText,
  onSortKey,
  onImportFiles,
}: MediaImportToolbarProps) {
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
          Import media
        </button>
        <input
          ref={inputRef}
          className="visually-hidden"
          data-testid="media-import-input"
          type="file"
          accept="video/*,audio/*,image/*"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length > 0) onImportFiles(files);
            event.target.value = "";
          }}
        />
        <p className="studio-media-tools__hint">or drop files here</p>
      </div>

      <div className="studio-media-tools__row">
        <label className="studio-media-tools__field">
          <span className="studio-media-tools__label">Filter</span>
          <input
            className="studio-media-tools__input"
            type="search"
            name="media-filter"
            placeholder="Filter media…"
            aria-label="Filter media"
            maxLength={80}
            value={filterText}
            onChange={(event) => onFilterText(event.target.value)}
          />
        </label>
        <label className="studio-media-tools__field studio-media-tools__field--sort">
          <span className="studio-media-tools__label">Sort</span>
          <select
            className="studio-media-tools__select"
            name="media-sort"
            aria-label="Sort media"
            value={sortKey}
            onChange={(event) => onSortKey(event.target.value as BinSortKey)}
          >
            <option value="recent">Recent</option>
            <option value="name">Name</option>
            <option value="duration">Duration</option>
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
