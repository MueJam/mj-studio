import { useStudioCopy } from "../studio/studio-copy";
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
  readonly onCommitSpeed: (clipId: string, speedMultiplier: number) => void;
}

const FIT_MODES: readonly TimelineFitMode[] = ["contain", "cover", "native"];

export function InspectorTransformSection({
  item,
  disabled,
  onCommitTransform,
  onCommitSpeed,
}: InspectorTransformSectionProps) {
  const copy = useStudioCopy();
  if (item.mediaKind === "audio") return null;
  const t = item.transform ?? createIdentityTransform("contain");
  const speedMultiplier = item.speedMultiplier ?? 1;
  const rotationDeg = Math.round((t.rotationRad * 180) / Math.PI);
  const wsolaMuted = speedMultiplier < 0.125 || speedMultiplier > 16;
  const update = (patch: Partial<TimelineTransformView>): void => {
    onCommitTransform(item.id, clampTransform({ ...t, ...patch }));
  };
  return (
    <section className="studio-insp-section" aria-label={copy.transformAndSpeed}>
      <h3 className="studio__group-title">{copy.transformAndSpeed}</h3>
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
          onChange={(scaleX) => update({ scale: { x: scaleX, y: t.scale.y } })}
        />
        <NumField
          label="Scale Y"
          testId="insp-scale-y"
          value={Number(t.scale.y.toFixed(2))}
          step={0.05}
          min={0.1}
          max={8}
          disabled={disabled}
          onChange={(scaleY) => update({ scale: { x: t.scale.x, y: scaleY } })}
        />
        <NumField
          label="Rotate (deg)"
          testId="insp-rotate-deg"
          value={rotationDeg}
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
        label={`Speed (${speedMultiplier.toFixed(2)}x)`}
        testId="insp-speed"
        value={speedMultiplier}
        step={0.0625}
        min={0.0625}
        max={64}
        disabled={disabled}
        onChange={(nextSpeed) => {
          if (Number.isFinite(nextSpeed) && nextSpeed >= 0.0625 && nextSpeed <= 64) {
            onCommitSpeed(item.id, nextSpeed);
          }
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
