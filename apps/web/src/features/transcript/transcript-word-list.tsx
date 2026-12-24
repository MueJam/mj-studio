import { useState } from "react";
import type { ProjectedTranscriptWord } from "./types";

export interface TranscriptWordListProps {
  readonly words: readonly ProjectedTranscriptWord[];
  readonly selectedWordIds: ReadonlySet<string>;
  readonly onToggleSelect: (wordId: string) => void;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onMoveWord: (wordId: string, direction: "up" | "down") => void;
  readonly onDropReorder: (sourceId: string, targetId: string) => void;
}

export function TranscriptWordList({
  words,
  selectedWordIds,
  onToggleSelect,
  onSeekFlicks,
  onMoveWord,
  onDropReorder,
}: TranscriptWordListProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  return (
    <ul className="studio-transcript__words" aria-label="Transcript words">
      {words.map((entry, index) => {
        const wid = entry.word.wordId;
        const selected = selectedWordIds.has(wid);
        return (
          <li
            key={wid}
            className="studio-transcript__word"
            data-selected={selected ? "true" : "false"}
            data-dragging={dragId === wid ? "true" : "false"}
            draggable
            onDragStart={() => setDragId(wid)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => {
              if (dragId !== null && dragId !== wid) e.preventDefault();
            }}
            onDrop={() => {
              if (dragId !== null && dragId !== wid) onDropReorder(dragId, wid);
              setDragId(null);
            }}
            onKeyDown={(e) => {
              if (e.altKey && e.key === "ArrowUp") {
                e.preventDefault();
                onMoveWord(wid, "up");
              } else if (e.altKey && e.key === "ArrowDown") {
                e.preventDefault();
                onMoveWord(wid, "down");
              }
            }}
          >
            <button
              type="button"
              className="studio-transcript__word-btn"
              data-testid={`transcript-word-${wid}`}
              aria-pressed={selected}
              onClick={() => {
                onToggleSelect(wid);
                onSeekFlicks(entry.timelineStartFlicks);
              }}
            >
              {entry.word.text}
            </button>
            <span className="studio-transcript__word-actions">
              <button
                type="button"
                className="studio-tl-btn"
                aria-label={`Move ${entry.word.text} up`}
                data-testid={`transcript-move-up-${wid}`}
                disabled={index === 0}
                onClick={() => onMoveWord(wid, "up")}
              >
                ↑
              </button>
              <button
                type="button"
                className="studio-tl-btn"
                aria-label={`Move ${entry.word.text} down`}
                data-testid={`transcript-move-down-${wid}`}
                disabled={index === words.length - 1}
                onClick={() => onMoveWord(wid, "down")}
              >
                ↓
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
