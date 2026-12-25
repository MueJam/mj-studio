import type { DragEvent } from "react";
import { Check, Film, Image, Music, Plus, Trash2, Upload } from "../studio/studio-icons";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { StudioMediaBinItem } from "../viewport/types";
import { MEDIA_DRAG_MIME } from "./media-kinds";
import WaveformCanvas from "./waveform-canvas";

export interface MediaItemListProps {
  readonly items: readonly StudioMediaBinItem[];
  readonly selectedClipId: string | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly theme?: string;
  readonly locale?: "en" | "ar";
  readonly onSelectClip: (clipId: string) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
  readonly onUploadToCloud?: (itemId: string) => void;
}

function handleDragStart(event: DragEvent<HTMLLIElement>, itemId: string): void {
  event.dataTransfer.setData(MEDIA_DRAG_MIME, itemId);
  event.dataTransfer.setData("text/plain", itemId);
  event.dataTransfer.effectAllowed = "copy";
}

function KindGlyph({ kind }: { readonly kind: StudioMediaBinItem["kind"] }) {
  if (kind === "audio") return <Music />;
  if (kind === "image") return <Image />;
  if (kind === "caption") return <span className="studio-media-item__kind-letter">T</span>;
  return <Film />;
}

function isLocalBinItem(item: StudioMediaBinItem): boolean {
  return (
    item.storageMode === "local" ||
    item.sourceBlob !== undefined ||
    (item.sourceUrl?.startsWith("blob:") ?? false)
  );
}

function resolveLabels(item: StudioMediaBinItem, isAr: boolean) {
  const isLocal = isLocalBinItem(item);
  const isUploading = item.uploadStatus === "uploading";
  const storageLabel = isLocal ? (isAr ? "محلي" : "Local") : isAr ? "سحابي" : "Cloud";
  const uploadLabel = isUploading
    ? `${item.uploadProgressPct ?? 0}%`
    : isAr
      ? "رفع للسحابة"
      : "Upload to Cloud";
  return { isLocal, isUploading, storageLabel, uploadLabel };
}

function MediaItemPreview({ item }: { readonly item: StudioMediaBinItem }) {
  return (
    <span className="studio-media-item__preview" data-kind={item.kind}>
      {item.thumbnailUrl !== undefined ? (
        <img
          className="studio-media-item__thumb"
          src={item.thumbnailUrl}
          alt=""
          width={160}
          height={90}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="studio-media-item__kind">
          <KindGlyph kind={item.kind} />
        </span>
      )}
      <span className="studio-media-item__check" aria-hidden="true">
        <Check />
      </span>
    </span>
  );
}

function MediaItemRow(props: {
  readonly item: StudioMediaBinItem;
  readonly selected: boolean;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly theme: string | undefined;
  readonly isAr: boolean;
  readonly onSelectClip: (clipId: string) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
  readonly onUploadToCloud: ((itemId: string) => void) | undefined;
}) {
  const { item, selected, fpsNum, fpsDen, theme, isAr } = props;
  const hasWaveform = item.waveform !== undefined && item.waveform.length > 0;
  const { isLocal, isUploading, storageLabel, uploadLabel } = resolveLabels(item, isAr);
  return (
    <li
      className="studio-media-item"
      data-selected={selected ? "true" : "false"}
      data-kind={item.kind}
      draggable
      onDragStart={(event) => handleDragStart(event, item.id)}
      data-media-id={item.id}
    >
      <button
        type="button"
        className="studio-bin-item studio-media-item__main"
        aria-pressed={selected}
        onClick={() => props.onSelectClip(item.id)}
      >
        <MediaItemPreview item={item} />
        <span className="studio-media-item__copy">
          <strong className="studio-media-item__title" title={item.title}>
            {item.title}
          </strong>
          <span className="studio-media-item__meta">
            {item.kind} · {formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)} ·{" "}
            <span data-storage-mode={isLocal ? "local" : "cloud"}>{storageLabel}</span>
          </span>
          {hasWaveform && item.waveform !== undefined && (
            <WaveformCanvas peaks={item.waveform} theme={theme} />
          )}
        </span>
      </button>
      <div className="studio-media-item__actions">
        {isLocal && props.onUploadToCloud !== undefined ? (
          <button
            type="button"
            className="studio-media-item__action"
            aria-label={uploadLabel}
            title={uploadLabel}
            disabled={isUploading}
            onClick={() => props.onUploadToCloud?.(item.id)}
          >
            <Upload />
          </button>
        ) : null}
        <button
          type="button"
          className="studio-media-item__action"
          aria-label={`Add ${item.title} to timeline`}
          title="Add to timeline"
          onClick={() => props.onAddToTimeline(item.id)}
        >
          <Plus />
        </button>
        <button
          type="button"
          className="studio-media-item__action studio-media-item__action--remove"
          aria-label={`Remove ${item.title} from project`}
          title="Remove from project"
          onClick={() => props.onRemoveItem(item.id)}
        >
          <Trash2 />
        </button>
      </div>
    </li>
  );
}

export default function MediaItemList({
  items,
  selectedClipId,
  fpsNum,
  fpsDen,
  theme,
  locale = "en",
  onSelectClip,
  onAddToTimeline,
  onRemoveItem,
  onUploadToCloud,
}: MediaItemListProps) {
  const isAr = locale === "ar";
  return (
    <ul className="studio-bin-list" aria-label={isAr ? "ملفات المشروع" : "Project media items"}>
      {items.map((item) => (
        <MediaItemRow
          key={item.id}
          item={item}
          selected={selectedClipId === item.id}
          fpsNum={fpsNum}
          fpsDen={fpsDen}
          theme={theme}
          isAr={isAr}
          onSelectClip={onSelectClip}
          onAddToTimeline={onAddToTimeline}
          onRemoveItem={onRemoveItem}
          onUploadToCloud={onUploadToCloud}
        />
      ))}
    </ul>
  );
}
