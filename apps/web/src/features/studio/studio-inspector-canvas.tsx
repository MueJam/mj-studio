import { STUDIO_ASPECT_IDS, type StudioAspectId } from "../viewport/types";
import { Check, Monitor, Ratio, SlidersHorizontal } from "./studio-icons";
import {
  STUDIO_PREVIEW_QUALITIES,
  type StagePixelSize,
  type StudioPreviewQuality,
} from "./studio-stage-geometry";

export interface StudioInspectorCanvasProps {
  readonly aspectId: StudioAspectId;
  readonly previewQuality: StudioPreviewQuality;
  readonly stageSize: StagePixelSize;
  readonly onAspectChange: (aspectId: StudioAspectId) => void;
  readonly onPreviewQualityChange: (quality: StudioPreviewQuality) => void;
}

const QUALITY_LABELS: Readonly<Record<StudioPreviewQuality, string>> = {
  "720p": "720p",
  "1080p": "1080p",
  "4k": "4K",
};

function FormatSection(p: Pick<StudioInspectorCanvasProps, "aspectId" | "onAspectChange">) {
  return (
    <section className="studio-canvas-section" aria-labelledby="canvas-format-title">
      <div className="studio-canvas-section__head">
        <h3 id="canvas-format-title">Format</h3>
        <span>Frame shape</span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: compact pressed-button tile group */}
      <div className="studio-format-grid" role="group" aria-label="Frame shape">
        {STUDIO_ASPECT_IDS.map((id) => {
          const active = p.aspectId === id;
          return (
            <button
              key={id}
              type="button"
              className="studio-format-tile"
              aria-pressed={active}
              data-testid={`aspect-${id}`}
              onClick={() => p.onAspectChange(id)}
            >
              <span className="studio-format-tile__shape" data-format={id} aria-hidden="true" />
              <span className="studio-format-tile__label">{id}</span>
              {active ? (
                <span className="studio-check" aria-hidden="true">
                  <Check />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function QualitySection(
  p: Pick<
    StudioInspectorCanvasProps,
    "aspectId" | "previewQuality" | "stageSize" | "onPreviewQualityChange"
  >,
) {
  return (
    <section className="studio-canvas-section" aria-labelledby="canvas-quality-title">
      <div className="studio-canvas-section__head">
        <h3 id="canvas-quality-title">Quality</h3>
        <span>Preview only</span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: compact pressed-button quality group */}
      <div className="studio-quality-row" role="group" aria-label="Preview quality">
        {STUDIO_PREVIEW_QUALITIES.map((quality) => {
          const active = p.previewQuality === quality;
          return (
            <button
              key={quality}
              type="button"
              className="studio-quality-pill"
              aria-pressed={active}
              data-testid={`quality-${quality}`}
              onClick={() => p.onPreviewQualityChange(quality)}
            >
              {active ? <Check aria-hidden="true" /> : null}
              <span>{QUALITY_LABELS[quality]}</span>
              {quality === "4k" ? <em>High</em> : null}
            </button>
          );
        })}
      </div>
      <div className="studio-preview-readout" data-testid="preview-size-readout">
        <span className="studio-preview-readout__icon">
          {p.previewQuality === "4k" ? <Monitor /> : <Ratio />}
        </span>
        <span>
          <strong>
            {p.stageSize.widthPx} × {p.stageSize.heightPx} px
          </strong>
          <small>
            {QUALITY_LABELS[p.previewQuality]} preview canvas · {p.aspectId} frame
          </small>
        </span>
      </div>
    </section>
  );
}

export function StudioInspectorCanvas(p: StudioInspectorCanvasProps) {
  return (
    <div
      id="inspector-panel-canvas"
      role="tabpanel"
      aria-labelledby="inspector-tab-canvas"
      className="studio-canvas-panel"
    >
      <FormatSection aspectId={p.aspectId} onAspectChange={p.onAspectChange} />
      <QualitySection
        aspectId={p.aspectId}
        previewQuality={p.previewQuality}
        stageSize={p.stageSize}
        onPreviewQualityChange={p.onPreviewQualityChange}
      />
      <p className="studio-canvas-note">
        <SlidersHorizontal aria-hidden="true" />
        Preview quality changes stage sharpness and memory use. Export resolution is chosen when
        video export ships.
      </p>
    </div>
  );
}
