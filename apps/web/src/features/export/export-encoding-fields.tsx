import { formatBitrateMbps } from "./export-dialog-helpers";
import type { ExportContainer, ExportSettings, ExportVideoCodec } from "./export-presets";

export function ExportEncodingFields(p: {
  readonly settings: ExportSettings;
  readonly disabled: boolean;
  readonly onContainerChange: (container: ExportContainer) => void;
  readonly onCodecChange: (codec: ExportVideoCodec) => void;
  readonly onNumberField: (
    field: "widthPx" | "heightPx" | "fps" | "videoBitrateBps",
    value: number,
  ) => void;
}) {
  return (
    <div className="studio-export-dialog__grid">
      <label className="studio-export-dialog__field">
        Container
        <select
          className="studio-export-dialog__select"
          aria-label="Container format"
          data-testid="export-container"
          value={p.settings.container}
          disabled={p.disabled}
          onChange={(e) => p.onContainerChange(e.target.value as ExportContainer)}
        >
          <option value="mp4">MP4 (.mp4)</option>
          <option value="webm">WebM (.webm)</option>
        </select>
      </label>
      <label className="studio-export-dialog__field">
        Codec
        <select
          className="studio-export-dialog__select"
          aria-label="Video codec"
          data-testid="export-codec"
          value={p.settings.codec}
          disabled={p.disabled}
          onChange={(e) => p.onCodecChange(e.target.value as ExportVideoCodec)}
        >
          <option value="avc">H.264 / AVC</option>
          <option value="vp9">VP9</option>
        </select>
      </label>
      <label className="studio-export-dialog__field">
        Width (px)
        <input
          type="number"
          className="studio-export-dialog__input"
          aria-label="Width in pixels"
          data-testid="export-width"
          min={16}
          max={7680}
          step={2}
          value={p.settings.widthPx}
          disabled={p.disabled}
          onChange={(e) => p.onNumberField("widthPx", Number(e.target.value))}
        />
      </label>
      <label className="studio-export-dialog__field">
        Height (px)
        <input
          type="number"
          className="studio-export-dialog__input"
          aria-label="Height in pixels"
          data-testid="export-height"
          min={16}
          max={7680}
          step={2}
          value={p.settings.heightPx}
          disabled={p.disabled}
          onChange={(e) => p.onNumberField("heightPx", Number(e.target.value))}
        />
      </label>
      <label className="studio-export-dialog__field">
        Frame rate (fps)
        <input
          type="number"
          className="studio-export-dialog__input"
          aria-label="Frame rate in frames per second"
          data-testid="export-fps"
          min={1}
          max={120}
          step={1}
          value={p.settings.fps}
          disabled={p.disabled}
          onChange={(e) => p.onNumberField("fps", Number(e.target.value))}
        />
      </label>
      <label className="studio-export-dialog__field">
        Video bitrate (Mbps)
        <input
          type="number"
          className="studio-export-dialog__input"
          aria-label="Video bitrate in megabits per second"
          data-testid="export-bitrate"
          min={0.25}
          max={150}
          step="any"
          value={formatBitrateMbps(p.settings.videoBitrateBps)}
          disabled={p.disabled}
          onChange={(e) =>
            p.onNumberField("videoBitrateBps", Math.round(Number(e.target.value) * 1_000_000))
          }
        />
      </label>
    </div>
  );
}
