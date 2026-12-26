"use client";

import { Field, Select } from "../../../components/ui/field";
import { STUDIO_ASPECT_IDS, type StudioAspectId } from "../../../studio-runtime/stage/types";
import type { TimelineItemView, TimelineTrackView } from "../../../studio-runtime/timeline/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "./copy";
import { StudioInspectorClip } from "./studio-inspector-clip";
import type { StudioInspectorTab, StudioPreviewQuality } from "./use-studio-chrome-state";

export interface StudioInspectorPanelProps {
  readonly activeTab: StudioInspectorTab;
  readonly aspectId: StudioAspectId;
  readonly previewQuality: StudioPreviewQuality;
  readonly track: TimelineTrackView | null;
  readonly item: TimelineItemView | null;
  readonly canExtractAudio: boolean;
  readonly onTabChange: (tab: StudioInspectorTab) => void;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onPreviewQualityChange: (quality: StudioPreviewQuality) => void;
  readonly onExtractAudio: () => void;
  readonly onToggleTrackMute: () => void;
}

export function StudioInspectorPanel(p: StudioInspectorPanelProps) {
  const copy = useStudioCopy();
  return (
    <aside className={styles.panelColumn} aria-label={copy.chrome.inspectorLabel}>
      <div className={styles.tabBar} role="tablist" aria-label={copy.chrome.inspectorLabel}>
        <button
          type="button"
          role="tab"
          className={styles.tabBtn}
          aria-selected={p.activeTab === "canvas"}
          onClick={() => p.onTabChange("canvas")}
        >
          {copy.inspector.tabCanvas}
        </button>
        <button
          type="button"
          role="tab"
          className={styles.tabBtn}
          aria-selected={p.activeTab === "clip"}
          onClick={() => p.onTabChange("clip")}
        >
          {copy.inspector.tabClip}
        </button>
      </div>
      <div className={styles.panelScroll}>
        {p.activeTab === "canvas" ? (
          <div className={styles.panelCard}>
            <Field label={copy.inspector.aspectLabel}>
              <Select
                value={p.aspectId}
                className="min-h-9 rounded-full border border-border-subtle bg-paper px-3 text-small"
                onChange={(event) => p.onAspectChange(event.target.value as StudioAspectId)}
              >
                {STUDIO_ASPECT_IDS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={copy.inspector.qualityLabel}>
              <Select
                value={p.previewQuality}
                className="min-h-9 rounded-full border border-border-subtle bg-paper px-3 text-small"
                onChange={(event) =>
                  p.onPreviewQualityChange(event.target.value as StudioPreviewQuality)
                }
              >
                <option value="full">Full</option>
                <option value="half">Half</option>
                <option value="quarter">Quarter</option>
              </Select>
            </Field>
          </div>
        ) : (
          <StudioInspectorClip
            track={p.track}
            item={p.item}
            canExtractAudio={p.canExtractAudio}
            onExtractAudio={p.onExtractAudio}
            onToggleTrackMute={p.onToggleTrackMute}
          />
        )}
      </div>
    </aside>
  );
}
