import type { RefObject } from "react";
import type { ExportControllerState } from "./export-controller";
import { formatEtaSeconds, formatPhaseLabel } from "./export-dialog-helpers";
import type { ExportContainer } from "./export-presets";

export function ExportDialogHeader(p: {
  readonly closeBtnRef: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
}) {
  return (
    <header className="studio-export-dialog__header">
      <div>
        <h2 id="studio-export-dialog-title" className="studio-export-dialog__title">
          Export video
        </h2>
        <p className="studio-export-dialog__subtitle">
          Local hardware WebCodecs export with 2-pass loudness mastering
        </p>
      </div>
      <button
        ref={p.closeBtnRef}
        type="button"
        className="studio-export-dialog__btn"
        aria-label="Close export dialog"
        data-testid="export-dialog-close"
        onClick={p.onClose}
      >
        Close
      </button>
    </header>
  );
}

export function ExportDialogFooter(p: {
  readonly running: boolean;
  readonly canStart: boolean;
  readonly state: ExportControllerState;
  readonly container: ExportContainer;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly onStart: () => void;
}) {
  const showDownload = p.state.phase === "done" && p.state.downloadUrl !== null;
  return (
    <footer className="studio-export-dialog__footer">
      {p.running ? (
        <button
          type="button"
          className="studio-export-dialog__btn"
          data-testid="export-cancel-btn"
          onClick={p.onCancel}
        >
          Cancel export
        </button>
      ) : (
        <button type="button" className="studio-export-dialog__btn" onClick={p.onClose}>
          Dismiss
        </button>
      )}
      {showDownload ? (
        <a
          className="studio-export-dialog__btn studio-export-dialog__btn--primary"
          data-testid="export-download-link"
          href={p.state.downloadUrl ?? undefined}
          download={p.state.fileName ?? `muejam-export.${p.container}`}
        >
          Download video
        </a>
      ) : (
        <button
          type="button"
          className="studio-export-dialog__btn studio-export-dialog__btn--primary"
          data-testid="export-start-btn"
          disabled={p.running || !p.canStart}
          onClick={p.onStart}
        >
          Start export
        </button>
      )}
    </footer>
  );
}

export function ExportProgressPanel(p: { readonly state: ExportControllerState }) {
  const pct = Math.round(p.state.progressNorm * 100);
  return (
    <div className="studio-export-dialog__progress" data-testid="export-progress-panel">
      <div className="studio-export-dialog__progress-row">
        <strong data-testid="export-phase">{formatPhaseLabel(p.state.phase)}</strong>
        <span data-testid="export-eta">{formatEtaSeconds(p.state.etaSeconds)}</span>
      </div>
      <progress
        className="studio-export-dialog__bar"
        aria-label="Export progress"
        max={100}
        value={pct}
      />
      <div className="studio-export-dialog__progress-row">
        <span>{pct}%</span>
        <span>
          {p.state.totalFrames > 0
            ? `${p.state.framesEncoded} / ${p.state.totalFrames} frames`
            : "Waiting for frames"}
        </span>
      </div>
    </div>
  );
}
