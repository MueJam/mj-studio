import { useStudioCopy } from "../studio/studio-copy";
import type { TimelineItemView } from "../timeline/types";
import type { AudioDuckingConfig } from "./ducking-config";
import { InspectorDuckingControls } from "./inspector-ducking-controls";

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
  const copy = useStudioCopy();
  const isAudioBearing = item.mediaKind === "audio" || item.mediaKind === "video";
  if (!isAudioBearing) return null;
  const gain = item.gainLinear ?? 1;
  const muted = item.audioMuted === true;

  return (
    <section className="studio-insp-section" aria-label={copy.audioAndDucking}>
      <h3 className="studio__group-title">{copy.audioAndDucking}</h3>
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
        <span>{copy.muteClipAudio}</span>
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
        <InspectorDuckingControls ducking={ducking} onUpdateDucking={onUpdateDucking} />
      </div>
      <p className="studio__panel-note" data-testid="insp-audio-fades-note">
        Clip fade-in/out ramps are deferred pending T-002 kernel schema &amp; T-015 DSP envelope
        support.
      </p>
    </section>
  );
}
