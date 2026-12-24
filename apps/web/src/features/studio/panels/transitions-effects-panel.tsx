import { FLICKS_PER_SECOND, TRANSITION_REGISTRY } from "@muejam/sdk";
import { useEffect, useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

interface CustomEffect {
  readonly id: string;
  readonly name: string;
}

function parseEffectEntry(entry: unknown): CustomEffect | null {
  if (typeof entry !== "object" || entry === null) return null;
  const row = entry as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" ? row.name : "";
  return id.length > 0 && name.length > 0 ? { id, name } : null;
}

function readEffects(payload: unknown): readonly CustomEffect[] {
  if (typeof payload !== "object" || payload === null) return [];
  const raw = (payload as Record<string, unknown>).effects;
  if (!Array.isArray(raw)) return [];
  return raw.map(parseEffectEntry).filter((item): item is CustomEffect => item !== null);
}

const FILTER_PRESETS = ["Warm Cairo", "Crisp Studio", "Cinema Noir", "Vibrant Reels"] as const;

export default function TransitionsEffectsPanel(p: StudioExtraPanelProps) {
  const [effects, setEffects] = useState<readonly CustomEffect[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<string>(FILTER_PRESETS[0]);

  useEffect(() => {
    let active = true;
    void fetch("/api/effects", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (active) setEffects(readEffects(data));
      })
      .catch(() => {
        // Offline safe: built-in SDK transitions and filters stay available.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      className="studio-extra-panel"
      data-testid="panel-transitions"
      aria-label="Transitions, Effects, and Filters"
    >
      <div className="studio-extra-panel__head">
        <h3>Transitions &amp; FX</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-card">
        <strong className="studio-panel-subtitle">Transitions</strong>
        <ul className="studio-panel-list">
          {TRANSITION_REGISTRY.map((entry) => (
            <li key={entry.id} className="studio-panel-list__item">
              <span>
                {entry.nameEn} ({(entry.defaultDurationFlicks / FLICKS_PER_SECOND).toFixed(2)}s)
              </span>
              <button
                type="button"
                className="studio-panel-btn"
                onClick={() => p.onAnnounce(`Applied transition "${entry.nameEn}".`)}
              >
                Apply
              </button>
            </li>
          ))}
        </ul>
        <strong className="studio-panel-subtitle">Filters</strong>
        <div className="studio-panel-row">
          {FILTER_PRESETS.map((filterName) => (
            <button
              key={filterName}
              type="button"
              className="studio-panel-btn"
              aria-pressed={selectedFilter === filterName}
              onClick={() => {
                setSelectedFilter(filterName);
                p.onAnnounce(`Applied filter "${filterName}".`);
              }}
            >
              {filterName}
            </button>
          ))}
        </div>
        {effects.length > 0 ? (
          <p className="studio-panel-note">Saved custom effects: {effects.length}</p>
        ) : null}
      </div>
    </section>
  );
}
