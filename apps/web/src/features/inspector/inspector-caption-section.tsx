import type { TimelineItemView } from "../timeline/types";

export interface InspectorCaptionSectionProps {
  readonly item: TimelineItemView;
  readonly disabled: boolean;
  readonly onCommitCaptionText: (clipId: string, text: string) => void;
  readonly onCommitCaptionStyle: (clipId: string, fontFamily: string, fontSizePx: number) => void;
}

const FONT_FAMILIES = [
  "system-ui",
  "Instrument Sans",
  "Instrument Serif",
  "JetBrains Mono",
] as const;

export function InspectorCaptionSection({
  item,
  disabled,
  onCommitCaptionText,
  onCommitCaptionStyle,
}: InspectorCaptionSectionProps) {
  if (item.mediaKind !== "caption") return null;
  const text = item.captionText ?? item.label;
  const fontFamily = item.captionFontFamily ?? "system-ui";
  const fontSizePx = item.captionFontSizePx ?? 36;

  return (
    <section className="studio-insp-section" aria-label="Caption properties">
      <h3 className="studio__group-title">Caption</h3>
      <label className="studio-insp-field">
        <span>Text</span>
        <textarea
          rows={2}
          disabled={disabled}
          value={text}
          data-testid="insp-caption-text"
          onChange={(e) => onCommitCaptionText(item.id, e.target.value)}
        />
      </label>
      <div className="studio-insp-grid">
        <label className="studio-insp-field">
          <span>Font</span>
          <select
            disabled={disabled}
            value={fontFamily}
            data-testid="insp-caption-font"
            onChange={(e) => onCommitCaptionStyle(item.id, e.target.value, fontSizePx)}
          >
            {FONT_FAMILIES.map((family) => (
              <option key={family} value={family}>
                {family}
              </option>
            ))}
          </select>
        </label>
        <label className="studio-insp-field">
          <span>Size ({fontSizePx} px)</span>
          <input
            type="number"
            min="8"
            max="256"
            step="1"
            disabled={disabled}
            value={fontSizePx}
            data-testid="insp-caption-size"
            onChange={(e) => {
              const next = Number(e.target.value);
              if (Number.isFinite(next) && next >= 8 && next <= 256) {
                onCommitCaptionStyle(item.id, fontFamily, next);
              }
            }}
          />
        </label>
      </div>
    </section>
  );
}
