import type { AudioDuckingConfig } from "./ducking-config";

export interface InspectorDuckingControlsProps {
  readonly ducking: AudioDuckingConfig;
  readonly onUpdateDucking: (patch: Partial<AudioDuckingConfig>) => void;
}

export function InspectorDuckingControls({
  ducking,
  onUpdateDucking,
}: InspectorDuckingControlsProps) {
  return (
    <div className="studio-insp-grid">
      <label className="studio-insp-field">
        <span>Threshold ({ducking.thresholdDb} dB)</span>
        <input
          type="number"
          min="-60"
          max="0"
          step="1"
          value={ducking.thresholdDb}
          data-testid="insp-ducking-threshold"
          onChange={(e) => onUpdateDucking({ thresholdDb: Number(e.target.value) })}
        />
      </label>
      <label className="studio-insp-field">
        <span>Ratio ({ducking.ratio}:1)</span>
        <input
          type="number"
          min="1"
          max="20"
          step="0.5"
          value={ducking.ratio}
          data-testid="insp-ducking-ratio"
          onChange={(e) => onUpdateDucking({ ratio: Number(e.target.value) })}
        />
      </label>
      <label className="studio-insp-field">
        <span>Attack ({ducking.attackMs} ms)</span>
        <input
          type="number"
          min="1"
          max="250"
          step="1"
          value={ducking.attackMs}
          data-testid="insp-ducking-attack"
          onChange={(e) => onUpdateDucking({ attackMs: Number(e.target.value) })}
        />
      </label>
      <label className="studio-insp-field">
        <span>Release ({ducking.releaseMs} ms)</span>
        <input
          type="number"
          min="10"
          max="2000"
          step="10"
          value={ducking.releaseMs}
          data-testid="insp-ducking-release"
          onChange={(e) => onUpdateDucking({ releaseMs: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}
