import type { ExportAudioNormalization } from "./export-presets";

const LUFS_PRESETS = [
  { value: -14, label: "-14 LUFS (YouTube / Social)" },
  { value: -16, label: "-16 LUFS (Podcast / Stereo)" },
  { value: -23, label: "-23 LUFS (Broadcast)" },
] as const;

export function ExportAudioNormSection(p: {
  readonly value: ExportAudioNormalization;
  readonly disabled: boolean;
  readonly onChange: (next: ExportAudioNormalization) => void;
}) {
  return (
    <div className="studio-export-dialog__section">
      <span className="studio-export-dialog__label">Audio normalization (BS.1770-4)</span>
      <div className="studio-export-dialog__grid">
        <label className="studio-export-dialog__field">
          <input
            type="checkbox"
            checked={p.value.enabled}
            disabled={p.disabled}
            data-testid="export-audio-norm-toggle"
            onChange={(e) => p.onChange({ ...p.value, enabled: e.target.checked })}
          />
          Normalize loudness
        </label>
        <label className="studio-export-dialog__field">
          Target loudness
          <select
            className="studio-export-dialog__input"
            aria-label="Target loudness in LUFS"
            data-testid="export-audio-norm-target"
            value={String(p.value.targetLufs)}
            disabled={p.disabled || !p.value.enabled}
            onChange={(e) => p.onChange({ ...p.value, targetLufs: Number(e.target.value) })}
          >
            {LUFS_PRESETS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
