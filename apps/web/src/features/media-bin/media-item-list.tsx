import type { DragEvent } from "react";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { StudioMediaBinItem } from "../viewport/types";
import { MEDIA_DRAG_MIME } from "./media-kinds";
import WaveformCanvas from "./waveform-canvas";

export interface MediaItemListProps {
  readonly items: readonly StudioMediaBinItem[];
  readonly selectedClipId: string | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly onSelectClip: (clipId: string) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
}

function handleDragStart(event: DragEvent<HTMLLIElement>, itemId: string): void {
  event.dataTransfer.setData(MEDIA_DRAG_MIME, itemId);
  event.dataTransfer.setData("text/plain", itemId);
  event.dataTransfer.effectAllowed = "copy";
}

export default function MediaItemList({
  items,
  selectedClipId,
  fpsNum,
  fpsDen,
  onSelectClip,
  onAddToTimeline,
  onRemoveItem,
}: MediaItemListProps) {
  return (
    <ul className="studio-bin-list" aria-label="Project media items">
      {items.map((item) => {
        const hasWaveform = item.waveform !== undefined && item.waveform.length > 0;
        return (
          <li
            key={item.id}
            className="studio-media-item"
            data-selected={selectedClipId === item.id ? "true" : "false"}
            draggable
            onDragStart={(event) => handleDragStart(event, item.id)}
            data-media-id={item.id}
          >
            <button
              type="button"
              className="studio-bin-item studio-media-item__main"
              aria-pressed={selectedClipId === item.id}
              onClick={() => onSelectClip(item.id)}
            >
              <span className="studio-media-item__preview" data-kind={item.kind}>
                {item.thumbnailUrl !== undefined ? (
                  <img
                    className="studio-media-item__thumb"
                    src={item.thumbnailUrl}
                    alt=""
                    width={64}
                    height={36}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span className="studio-media-item__kind">{item.kind}</span>
                )}
              </span>
              <span className="studio-media-item__copy">
                <strong className="studio-media-item__title">{item.title}</strong>
                <span className="studio-media-item__meta">
                  {item.kind} · {formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)}
                </span>
                {hasWaveform && item.waveform !== undefined && (
                  <WaveformCanvas peaks={item.waveform} />
                )}
              </span>
            </button>
            <div className="studio-media-item__actions">
              <button
                type="button"
                className="studio-media-item__action"
                aria-label={`Add ${item.title} to timeline`}
                onClick={() => onAddToTimeline(item.id)}
              >
                Add
              </button>
              <button
                type="button"
                className="studio-media-item__action studio-media-item__action--remove"
                aria-label={`Remove ${item.title} from project`}
                onClick={() => onRemoveItem(item.id)}
              >
                Remove
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
