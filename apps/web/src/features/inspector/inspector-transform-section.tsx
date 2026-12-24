import {
  createIdentityTransform,
  type TimelineFitMode,
  type TimelineItemView,
  type TimelineTransformView,
} from "../timeline/types";
import { clampTransform } from "./ducking-config";
import { NumField } from "./num-field";

export interface InspectorTransformSectionProps {
  readonly item: TimelineItemView;
  readonly disabled: boolean;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onCommitSpeed: (clipId: string, speed: number) => void;
}

const FIT_MODES: readonly TimelineFitMode[] = ["contain", "cover", "native"];

export function InspectorTransformSection({
  item,
  disabled,
  onCommitTransform,
  onCommitSpeed,
}: InspectorTransformSectionProps) {
  if (item.mediaKind === "audio") return null;
  const t = item.transform ?? createIdentityTransform("contain");
  const speed = item.speedMultiplier ?? 1;
  const rotDeg = Math.round((t.rotationRad * 180) / Math.PI);
  const wsolaMuted = speed < 0.125 || speed > 16;
  const update = (patch: Partial<TimelineTransformView>): void => {
    onCommitTransform(item.id, clampTransform({ ...t, ...patch }));
  };
  return (
    <section className="studio-insp-section" aria-label="Transform and timing">
      <h3 className="studio__group-title">Transform &amp; Timing</h3>
      <div className="studio-insp-grid">
        <NumField
          label="Pos X (norm)"
          testId="insp-pos-x"
          value={Number(t.positionNorm.xNorm.toFixed(3))}
          step={0.01}
          min={-1}
          max={2}
          disabled={disabled}
          onChange={(xNorm) => update({ positionNorm: { xNorm, yNorm: t.positionNorm.yNorm } })}
        />
        <NumField
          label="Pos Y (norm)"
          testId="insp-pos-y"
          value={Number(t.positionNorm.yNorm.toFixed(3))}
          step={0.01}
          min={-1}
          max={2}
          disabled={disabled}
          onChange={(yNorm) => update({ positionNorm: { xNorm: t.positionNorm.xNorm, yNorm } })}
        />
        <NumField
          label="Scale X"
          testId="insp-scale-x"
          value={Number(t.scale.x.toFixed(2))}
          step={0.05}
          min={0.1}
          max={8}
          disabled={disabled}
          onChange={(x) => update({ scale: { x, y: t.scale.y } })}
        />
        <NumField
          label="Scale Y"
          testId="insp-scale-y"
          value={Number(t.scale.y.toFixed(2))}
          step={0.05}
          min={0.1}
          max={8}
          disabled={disabled}
          onChange={(y) => update({ scale: { x: t.scale.x, y } })}
        />
        <NumField
          label="Rotate (deg)"
          testId="insp-rotate-deg"
          value={rotDeg}
          step={1}
          min={-360}
          max={360}
          disabled={disabled}
          onChange={(deg) => update({ rotationRad: (deg * Math.PI) / 180 })}
        />
      </div>
      <label className="studio-insp-field">
        <span>Opacity ({Math.round(t.opacityNorm * 100)}%)</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          disabled={disabled}
          value={t.opacityNorm}
          data-testid="insp-opacity"
          onChange={(e) => update({ opacityNorm: Number(e.target.value) })}
        />
      </label>
      <label className="studio-insp-field">
        <span>Fit mode</span>
        <select
          disabled={disabled}
          value={t.fitMode}
          data-testid="insp-fit-mode"
          onChange={(e) => update({ fitMode: e.target.value as TimelineFitMode })}
        >
          {FIT_MODES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <NumField
        label={`Speed (${speed.toFixed(2)}x)`}
        testId="insp-speed"
        value={speed}
        step={0.0625}
        min={0.0625}
        max={64}
        disabled={disabled}
        onChange={(v) => {
          if (Number.isFinite(v) && v >= 0.0625 && v <= 64) onCommitSpeed(item.id, v);
        }}
      />
      {wsolaMuted ? (
        <p className="studio__panel-note" data-testid="insp-wsola-note">
          Audio muted outside WSOLA range (0.125x–16.0x).
        </p>
      ) : null}
    </section>
  );
}
