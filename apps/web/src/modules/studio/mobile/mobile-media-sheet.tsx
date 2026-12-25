"use client";

import { CloudUpload, Plus, Upload } from "lucide-react";
import { useRef } from "react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import { Notice } from "../../../components/ui/notice";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileMediaSheetProps {
  readonly open: boolean;
  readonly copy: MobileStudioCopy;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly onImportFiles: (files: readonly File[]) => Promise<void>;
  readonly onAppendMedia: (item: StudioMediaBinItem) => void;
  readonly onUploadToCloud: (item: StudioMediaBinItem) => void;
  readonly onClose: () => void;
}

export function MobileMediaSheet(p: MobileMediaSheetProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  return (
    <Sheet
      side="bottom"
      open={p.open}
      onOpenChange={(next) => {
        if (!next) p.onClose();
      }}
      title={p.copy.media}
      closeLabel={p.copy.close}
    >
      <div className="flex flex-col gap-3" data-testid="mobile-media-sheet">
        <Button type="button" variant="primary" onClick={() => fileRef.current?.click()}>
          <span className="inline-flex items-center gap-2">
            <Upload aria-hidden="true" className="size-4" />
            <span>{p.copy.importMedia}</span>
          </span>
        </Button>
        <input
          ref={fileRef}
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
        {p.binItems.length === 0 ? (
          <Notice tone="info">{p.copy.emptyMedia}</Notice>
        ) : (
          <ul className="flex flex-col gap-2">
            {p.binItems.map((item) => {
              const isCloud = item.storageMode === "cloud";
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-xs border border-border-subtle bg-paper-raised p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-small font-semibold text-ink">{item.title}</span>
                    <Badge tone={isCloud ? "success" : "info"}>
                      {isCloud ? p.copy.cloudBadge : p.copy.localBadge}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={() => p.onAppendMedia(item)}>
                      <span className="inline-flex items-center gap-1.5">
                        <Plus aria-hidden="true" className="size-4" />
                        <span>{p.copy.appendClip}</span>
                      </span>
                    </Button>
                    {!isCloud ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => p.onUploadToCloud(item)}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <CloudUpload aria-hidden="true" className="size-4" />
                          <span>{p.copy.uploadToCloud}</span>
                        </span>
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
