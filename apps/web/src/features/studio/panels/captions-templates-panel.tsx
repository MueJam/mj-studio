import { applyCaptionTemplate, CAPTION_TEMPLATES, type CaptionTemplateId } from "@muejam/sdk";
import { useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

export default function CaptionsTemplatesPanel(p: StudioExtraPanelProps) {
  const [selectedId, setSelectedId] = useState<CaptionTemplateId>(
    CAPTION_TEMPLATES[0]?.id ?? "bold-pop",
  );
  const [direction, setDirection] = useState<"rtl" | "ltr">("rtl");
  const [appliedLabel, setAppliedLabel] = useState<string | null>(null);

  const handleApply = () => {
    const applied = applyCaptionTemplate(selectedId, { direction });
    const message = `Applied "${applied.templateId}" (${applied.direction.toUpperCase()}, ${applied.style.fontFamily} ${applied.style.fontSizePx}px).`;
    setAppliedLabel(message);
    p.onAnnounce(message);
  };

  return (
    <section
      className="studio-extra-panel"
      data-testid="panel-captions"
      aria-label="Caption Templates"
    >
      <div className="studio-extra-panel__head">
        <h3>Caption Templates</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-card">
        <div className="studio-panel-row">
          <button
            type="button"
            className="studio-panel-btn"
            aria-pressed={direction === "rtl"}
            onClick={() => setDirection("rtl")}
          >
            RTL (AR)
          </button>
          <button
            type="button"
            className="studio-panel-btn"
            aria-pressed={direction === "ltr"}
            onClick={() => setDirection("ltr")}
          >
            LTR (EN)
          </button>
        </div>
        <ul className="studio-panel-list">
          {CAPTION_TEMPLATES.map((tpl) => (
            <li key={tpl.id} className="studio-panel-list__item">
              <span>
                <strong>{tpl.nameEn}</strong> · {tpl.arabicFontFamily}
              </span>
              <button
                type="button"
                className="studio-panel-btn"
                aria-pressed={selectedId === tpl.id}
                onClick={() => setSelectedId(tpl.id)}
              >
                {selectedId === tpl.id ? "Selected" : "Select"}
              </button>
            </li>
          ))}
        </ul>
        {appliedLabel !== null ? <p className="studio-panel-note">{appliedLabel}</p> : null}
        <button
          type="button"
          className="studio-panel-btn studio-panel-btn--primary"
          onClick={handleApply}
        >
          Apply Design Plan
        </button>
      </div>
    </section>
  );
}
