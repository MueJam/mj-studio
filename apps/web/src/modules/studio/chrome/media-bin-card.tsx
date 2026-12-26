"use client";

import { CloudUpload, Plus } from "lucide-react";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "./copy";

export interface MediaBinCardProps {
  readonly item: StudioMediaBinItem;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onAppend: () => void;
  readonly onUpload?: () => void;
}

export function MediaBinCard({ item, selected, onSelect, onAppend, onUpload }: MediaBinCardProps) {
  const copy = useStudioCopy();
  const isCloud = item.storageMode === "cloud";
  const pillCls = isCloud ? styles.mediaPillSuccess : styles.mediaPillInfo;
  return (
    <div className={styles.mediaCard} data-selected={selected ? "true" : "false"}>
      <div className={styles.fieldRow}>
        <button
          type="button"
          className={`${styles.mediaTitle} mj-focus-ring text-start`}
          onClick={onSelect}
        >
          {item.title}
        </button>
        <span className={`${styles.mediaPill} ${pillCls}`}>
          {isCloud ? copy.cloud.cloudBadge : copy.cloud.localBadge}
        </span>
      </div>
      <div className={styles.fieldRow}>
        <span className={styles.mediaMeta}>{item.kind}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isCloud && onUpload !== undefined ? (
            <button
              type="button"
              className={`${styles.mediaActionBtn} mj-focus-ring`}
              onClick={onUpload}
            >
              <CloudUpload aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{copy.cloud.uploadToCloud}</span>
            </button>
          ) : null}
          <button
            type="button"
            className={`${styles.mediaActionBtnPrimary} mj-focus-ring`}
            aria-label={`${copy.media.appendClip}: ${item.title}`}
            onClick={onAppend}
          >
            <Plus aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
}
