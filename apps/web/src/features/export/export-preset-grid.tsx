import { EXPORT_PRESETS, type ExportPresetId } from "./export-presets";

export function ExportPresetGrid(p: {
  readonly selectedPresetId: ExportPresetId;
  readonly disabled: boolean;
  readonly onSelectPreset: (presetId: ExportPresetId) => void;
}) {
  return (
    <div className="studio-export-dialog__section">
      <span className="studio-export-dialog__label" id="export-presets-label">
        Preset
      </span>
      <fieldset className="studio-export-dialog__presets" aria-labelledby="export-presets-label">
        {EXPORT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="studio-export-dialog__preset"
            data-testid={`export-preset-${preset.id}`}
            aria-pressed={p.selectedPresetId === preset.id}
            disabled={p.disabled}
            onClick={() => p.onSelectPreset(preset.id)}
          >
            <strong>{preset.label}</strong>
            <small>{preset.description}</small>
          </button>
        ))}
      </fieldset>
    </div>
  );
}
