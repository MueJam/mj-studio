"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Input, Select } from "../../../components/ui/field";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "./copy";
import { MediaBinCard } from "./media-bin-card";

export interface StudioMediaBinProps {
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedMediaId: string | null;
  readonly onSelectMedia: (id: string) => void;
  readonly onAppendMedia: (item: StudioMediaBinItem) => void;
  readonly onImportFiles: (files: readonly File[]) => Promise<void>;
  readonly onUploadToCloud?: (item: StudioMediaBinItem) => void;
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
        className="min-h-9 rounded-full border border-border-subtle bg-paper px-3 text-small"
      />
      <div className={styles.fieldRow}>
        <Select
          aria-label={copy.media.sortLabel}
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as "recent" | "name" | "duration")}
          className="min-h-9 rounded-full border border-border-subtle bg-paper px-3 text-small"
        >
          <option value="recent">{copy.media.sortRecent}</option>
          <option value="name">{copy.media.sortName}</option>
          <option value="duration">{copy.media.sortDuration}</option>
        </Select>
        <button
          type="button"
          className={`${styles.mediaActionBtnPrimary} mj-focus-ring shrink-0`}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{copy.media.importMedia}</span>
        </button>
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
