import { listMotionPackItems, MOTION_PACKS, type MotionPackId } from "@muejam/sdk";
import { useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

export default function MotionPacksPanel(p: StudioExtraPanelProps) {
  const [packId, setPackId] = useState<MotionPackId>(MOTION_PACKS[0]?.id ?? "business");
  const items = listMotionPackItems(packId);

  return (
    <section className="studio-extra-panel" data-testid="panel-motion" aria-label="Motion Packs">
      <div className="studio-extra-panel__head">
        <h3>Motion Packs ({MOTION_PACKS.length})</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-row" role="tablist" aria-label="Motion pack categories">
        {MOTION_PACKS.map((pack) => (
          <button
            key={pack.id}
            type="button"
            role="tab"
            aria-selected={pack.id === packId}
            className="studio-panel-btn"
            onClick={() => setPackId(pack.id)}
          >
            {pack.nameEn}
          </button>
        ))}
      </div>
      <ul className="studio-panel-list">
        {items.map((item) => (
          <li key={item.id} className="studio-panel-list__item">
            <span>
              <strong>{item.labelEn}</strong> · {item.category}
            </span>
            <button
              type="button"
              className="studio-panel-btn"
              onClick={() => p.onAnnounce(`Inserted motion graphic "${item.labelEn}".`)}
            >
              Add
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
