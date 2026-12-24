import { MAX_SILENCE_PADDING_MS, MIN_SILENCE_PADDING_MS } from "@muejam/sdk";

export interface TranscriptSilenceBarProps {
  readonly paddingMs: number;
  readonly minSilenceMs: number;
  readonly silenceCount: number;
  readonly disabled: boolean;
  readonly onPaddingChange: (ms: number) => void;
  readonly onMinSilenceChange: (ms: number) => void;
  readonly onRemoveSilences: () => void;
}

export function TranscriptSilenceBar({
  paddingMs,
  minSilenceMs,
  silenceCount,
  disabled,
  onPaddingChange,
  onMinSilenceChange,
  onRemoveSilences,
}: TranscriptSilenceBarProps) {
  return (
    <div className="studio-transcript__silence" data-testid="transcript-silence-bar">
      <label className="studio-transcript__field">
        <span>Pad (ms)</span>
        <input
          type="number"
          min={MIN_SILENCE_PADDING_MS}
          max={MAX_SILENCE_PADDING_MS}
          step={5}
          value={paddingMs}
          data-testid="transcript-padding-ms"
          onChange={(e) => onPaddingChange(Number(e.target.value))}
        />
      </label>
      <label className="studio-transcript__field">
        <span>Min (ms)</span>
        <input
          type="number"
          min={100}
          max={5000}
          step={50}
          value={minSilenceMs}
          data-testid="transcript-min-silence-ms"
          onChange={(e) => onMinSilenceChange(Number(e.target.value))}
        />
      </label>
      <button
        type="button"
        className="studio-tl-btn"
        data-testid="transcript-remove-silences"
        disabled={disabled || silenceCount === 0}
        onClick={onRemoveSilences}
      >
        Cut Silences ({silenceCount})
      </button>
    </div>
  );
}
