import { formatFlicksAsTimecode } from "./export-presets";

export function ExportRangeSection(p: {
  readonly mode: "full" | "range";
  readonly timelineDurationFlicks: number;
  readonly rangeStartSec: string;
  readonly rangeEndSec: string;
  readonly disabled: boolean;
  readonly onModeChange: (mode: "full" | "range") => void;
  readonly onStartSecChange: (value: string) => void;
  readonly onEndSecChange: (value: string) => void;
}) {
  return (
    <div className="studio-export-dialog__section">
      <span className="studio-export-dialog__label">Range</span>
      <fieldset className="studio-export-dialog__range-toggle" aria-label="Export range">
        <button
          type="button"
          className="studio-export-dialog__preset"
          data-testid="export-range-full"
          aria-pressed={p.mode === "full"}
          disabled={p.disabled}
          onClick={() => p.onModeChange("full")}
        >
          <strong>Full timeline</strong>
          <small>{formatFlicksAsTimecode(p.timelineDurationFlicks)}</small>
        </button>
        <button
          type="button"
          className="studio-export-dialog__preset"
          data-testid="export-range-custom"
          aria-pressed={p.mode === "range"}
          disabled={p.disabled}
          onClick={() => p.onModeChange("range")}
        >
          <strong>Custom range</strong>
          <small>Exact Flicks bounds</small>
        </button>
      </fieldset>
      {p.mode === "range" ? (
        <div className="studio-export-dialog__grid">
          <label className="studio-export-dialog__field">
            Start (sec)
            <input
              type="number"
              className="studio-export-dialog__input"
              aria-label="Range start seconds"
              data-testid="export-range-start"
              min={0}
              step={0.1}
              value={p.rangeStartSec}
              disabled={p.disabled}
              onChange={(e) => p.onStartSecChange(e.target.value)}
            />
          </label>
          <label className="studio-export-dialog__field">
            End (sec)
            <input
              type="number"
              className="studio-export-dialog__input"
              aria-label="Range end seconds"
              data-testid="export-range-end"
              min={0}
              step={0.1}
              value={p.rangeEndSec}
              disabled={p.disabled}
              onChange={(e) => p.onEndSecChange(e.target.value)}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
