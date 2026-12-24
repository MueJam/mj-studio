import type { TimelineItemView } from "../timeline/types";
import type { AudioDuckingConfig } from "./ducking-config";

export interface InspectorAudioSectionProps {
  readonly item: TimelineItemView;
  readonly disabled: boolean;
  readonly canExtractAudio: boolean;
  readonly ducking: AudioDuckingConfig;
  readonly onCommitGain: (clipId: string, gainLinear: number, audioMuted?: boolean) => void;
  readonly onExtractAudio: (clipId: string) => void;
  readonly onExportWav?: (clipId: string) => void;
  readonly onUpdateDucking: (patch: Partial<AudioDuckingConfig>) => void;
}

function gainToDbLabel(gainLinear: number): string {
  if (gainLinear <= 0) return "-∞ dB";
  return `${(20 * Math.log10(gainLinear)).toFixed(1)} dB`;
}

export function InspectorAudioSection({
  item,
  disabled,
  canExtractAudio,
  ducking,
  onCommitGain,
  onExtractAudio,
  onExportWav,
  onUpdateDucking,
}: InspectorAudioSectionProps) {
  const isAudioBearing = item.mediaKind === "audio" || item.mediaKind === "video";
  if (!isAudioBearing) return null;
  const gain = item.gainLinear ?? 1;
  const muted = item.audioMuted === true;

  return (
    <section className="studio-insp-section" aria-label="Audio and ducking">
      <h3 className="studio__group-title">Audio &amp; Ducking</h3>
      <label className="studio-insp-field">
        <span>Gain ({gainToDbLabel(gain)})</span>
        <input
          type="range"
          min="0"
          max="4"
          step="0.05"
          disabled={disabled}
          value={gain}
          data-testid="insp-gain"
          onChange={(e) => onCommitGain(item.id, Number(e.target.value), muted)}
        />
      </label>
      <label className="studio-insp-check">
        <input
          type="checkbox"
          disabled={disabled}
          checked={muted}
          data-testid="insp-audio-muted"
          onChange={(e) => onCommitGain(item.id, gain, e.target.checked)}
        />
        <span>Mute clip audio</span>
      </label>
      {item.mediaKind === "video" ? (
        <div className="studio-insp-actions">
          <button
            type="button"
            className="studio-tl-btn"
            data-testid="insp-audio-extract-audio"
            disabled={disabled || !canExtractAudio}
            onClick={() => onExtractAudio(item.id)}
          >
            Extract Audio
          </button>
          {onExportWav !== undefined ? (
            <button
              type="button"
              className="studio-tl-btn"
              data-testid="insp-export-wav"
              disabled={disabled || item.hasEmbeddedAudio === false}
              onClick={() => onExportWav(item.id)}
            >
              Export .wav
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="studio-insp-ducking">
        <label className="studio-insp-check">
          <input
            type="checkbox"
            checked={ducking.enabled}
            data-testid="insp-ducking-enabled"
            onChange={(e) => onUpdateDucking({ enabled: e.target.checked })}
          />
          <span>Auto-duck music (project bus)</span>
        </label>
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
      </div>
      <p className="studio__panel-note" data-testid="insp-audio-fades-note">
        Clip fade-in/out ramps are deferred pending T-002 kernel schema &amp; T-015 DSP envelope
        support.
      </p>
    </section>
  );
}
