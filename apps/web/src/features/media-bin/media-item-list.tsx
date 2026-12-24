import type { DragEvent } from "react";
import { Check, Film, Image, Music, Plus, Trash2 } from "../studio/studio-icons";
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
  readonly onSelectClip: (clipId: string) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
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

export default function MediaItemList({
  items,
  selectedClipId,
  fpsNum,
  fpsDen,
  theme,
  onSelectClip,
  onAddToTimeline,
  onRemoveItem,
}: MediaItemListProps) {
  return (
    <ul className="studio-bin-list" aria-label="Project media items">
      {items.map((item) => {
        const hasWaveform = item.waveform !== undefined && item.waveform.length > 0;
        const selected = selectedClipId === item.id;
        return (
          <li
            key={item.id}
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
              onClick={() => onSelectClip(item.id)}
            >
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
              <span className="studio-media-item__copy">
                <strong className="studio-media-item__title" title={item.title}>
                  {item.title}
                </strong>
                <span className="studio-media-item__meta">
                  {item.kind} · {formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)}
                </span>
                {hasWaveform && item.waveform !== undefined && (
                  <WaveformCanvas peaks={item.waveform} theme={theme} />
                )}
              </span>
            </button>
            <div className="studio-media-item__actions">
              <button
                type="button"
                className="studio-media-item__action"
                aria-label={`Add ${item.title} to timeline`}
                title="Add to timeline"
                onClick={() => onAddToTimeline(item.id)}
              >
                <Plus />
              </button>
              <button
                type="button"
                className="studio-media-item__action studio-media-item__action--remove"
                aria-label={`Remove ${item.title} from project`}
                title="Remove from project"
                onClick={() => onRemoveItem(item.id)}
              >
                <Trash2 />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
