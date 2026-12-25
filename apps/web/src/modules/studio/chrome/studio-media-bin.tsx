"use client";

import { CloudUpload, Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Input, Select } from "../../../components/ui/field";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "./copy";

export interface StudioMediaBinProps {
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedMediaId: string | null;
  readonly onSelectMedia: (id: string) => void;
  readonly onAppendMedia: (item: StudioMediaBinItem) => void;
  readonly onImportFiles: (files: readonly File[]) => Promise<void>;
  readonly onUploadToCloud?: (item: StudioMediaBinItem) => void;
}

function MediaBinCard({
  item,
  selected,
  onSelect,
  onAppend,
  onUpload,
}: {
  readonly item: StudioMediaBinItem;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onAppend: () => void;
  readonly onUpload?: () => void;
}) {
  const copy = useStudioCopy();
  const isCloud = item.storageMode === "cloud";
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
        <Badge tone={isCloud ? "success" : "info"}>
          {isCloud ? copy.cloud.cloudBadge : copy.cloud.localBadge}
        </Badge>
      </div>
      <span className={styles.mediaMeta}>{item.kind}</span>
      <div className={styles.fieldRow}>
        <Button
          type="button"
          variant="secondary"
          aria-label={`${copy.media.appendClip}: ${item.title}`}
          onClick={onAppend}
        >
          <Plus aria-hidden="true" className="size-3.5" />
        </Button>
        {!isCloud && onUpload !== undefined ? (
          <Button type="button" variant="secondary" onClick={onUpload}>
            <span className="inline-flex items-center gap-1">
              <CloudUpload aria-hidden="true" className="size-3.5" />
              <span>{copy.cloud.uploadToCloud}</span>
            </span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function StudioMediaBin(p: StudioMediaBinProps) {
  const copy = useStudioCopy();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<"recent" | "name" | "duration">("recent");
  const normalized = query.trim().toLowerCase();
  const filtered = p.binItems
    .filter((item) => normalized.length === 0 || item.title.toLowerCase().includes(normalized))
    .slice()
    .sort((a, b) =>
      sortKey === "name"
        ? a.title.localeCompare(b.title)
        : sortKey === "duration"
          ? b.durationFlicks - a.durationFlicks
          : 0,
    );

  return (
    <>
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={copy.media.searchPlaceholder}
        aria-label={copy.media.searchPlaceholder}
      />
      <div className={styles.fieldRow}>
        <Select
          aria-label={copy.media.sortLabel}
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as "recent" | "name" | "duration")}
        >
          <option value="recent">{copy.media.sortRecent}</option>
          <option value="name">{copy.media.sortName}</option>
          <option value="duration">{copy.media.sortDuration}</option>
        </Select>
        <Button type="button" variant="secondary" onClick={() => fileInputRef.current?.click()}>
          <span className="inline-flex items-center gap-1.5">
            <Upload aria-hidden="true" className="size-4" />
            <span>{copy.media.importMedia}</span>
          </span>
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,audio/*,image/*"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void p.onImportFiles(files);
          }}
        />
      </div>
      {filtered.length === 0 ? (
        <p className="text-label text-ink-muted">
          {p.binItems.length === 0 ? copy.media.empty : copy.media.noMatch}
        </p>
      ) : (
        <div className={styles.mediaGrid}>
          {filtered.map((item) => (
            <MediaBinCard
              key={item.id}
              item={item}
              selected={p.selectedMediaId === item.id}
              onSelect={() => p.onSelectMedia(item.id)}
              onAppend={() => p.onAppendMedia(item)}
              {...(p.onUploadToCloud !== undefined
                ? { onUpload: () => p.onUploadToCloud?.(item) }
                : {})}
            />
          ))}
        </div>
      )}
    </>
  );
}
