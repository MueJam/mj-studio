import { useMemo, useState } from "react";
import type { ReplaceTrackUpdate } from "../timeline/kernel-types";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import {
  compileDeleteWords,
  compileExciseSilences,
  compileReorderSegments,
  projectWordsOntoTimeline,
} from "./rough-cut-compiler";
import { buildSampleTranscript, parseTranscriptDocumentJson } from "./transcript-client";
import { dropWordOrder, swapWordOrder, toggleWordId } from "./transcript-helpers";
import { TranscriptSilenceBar } from "./transcript-silence-bar";
import { TranscriptWordList } from "./transcript-word-list";
import type { TranscriptDocumentData } from "./types";

export interface TranscriptPanelProps {
  readonly model: TimelineViewModel;
  readonly onApplyBatch: (
    updates: readonly ReplaceTrackUpdate[],
    hints: Readonly<Record<string, Partial<TimelineItemView>>>,
    label: string,
  ) => Promise<boolean>;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onAnnounce: (message: string) => void;
}

export function TranscriptPanel(p: TranscriptPanelProps) {
  const [doc, setDoc] = useState<TranscriptDocumentData | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [paddingMs, setPaddingMs] = useState(80);
  const [minSilenceMs, setMinSilenceMs] = useState(250);
  const [status, setStatus] = useState<string | null>(null);
  const words = useMemo(
    () => (doc === null ? [] : projectWordsOntoTimeline(p.model, doc)),
    [doc, p.model],
  );
  const runBatch = async (res: ReturnType<typeof compileDeleteWords>, msg: string) => {
    if (!res.ok) return setStatus(res.message);
    if (await p.onApplyBatch(res.updates, res.hints, "transcript_rough_cut")) {
      setSelected(new Set());
      setStatus(msg);
      p.onAnnounce(msg);
    }
  };
  const handleLoadSample = () => {
    const clip = p.model.tracks
      .find((t) => t.kind === "main")
      ?.items.find((i) => i.kind === "clip");
    if (clip?.assetId === undefined) return setStatus("Add a clip on Video 1 first.");
    setDoc(buildSampleTranscript(clip.assetId, clip.durationFlicks));
    setSelected(new Set());
    setStatus("Loaded sample transcript bound to Video 1 source PTS.");
  };
  const handleImportFile = async (file: File | undefined) => {
    if (file === undefined) return;
    const parsed = parseTranscriptDocumentJson(await file.text());
    if (!parsed.ok) return setStatus(parsed.message);
    setDoc(parsed.doc);
    setSelected(new Set());
    setStatus(`Loaded ${parsed.doc.words.length} words.`);
  };
  const reorder = (ids: string[] | null) => {
    if (doc === null || ids === null) return;
    void runBatch(
      compileReorderSegments({ model: p.model, transcript: doc, orderedWordIds: ids }),
      "Reordered transcript segment.",
    );
  };
  const handleDelete = () =>
    doc &&
    void runBatch(
      compileDeleteWords({ model: p.model, transcript: doc, wordIds: [...selected] }),
      `Deleted ${selected.size} word(s). Ctrl+Z restores.`,
    );
  const handleSilences = () =>
    doc &&
    void runBatch(
      compileExciseSilences({
        model: p.model,
        transcript: doc,
        paddingMs,
        minSilenceDurationMs: minSilenceMs,
      }),
      "Excised silences. Ctrl+Z restores.",
    );
  return (
    <div className="studio-transcript" data-testid="transcript-panel">
      <div className="studio-transcript__actions">
        <button
          type="button"
          className="studio-tl-btn"
          data-testid="transcript-load-sample"
          onClick={handleLoadSample}
        >
          Load Sample
        </button>
        <label className="studio-tl-btn">
          Import JSON
          <input
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => void handleImportFile(e.target.files?.[0])}
          />
        </label>
        <button
          type="button"
          className="studio-tl-btn"
          data-testid="transcript-delete-selected"
          disabled={doc === null || selected.size === 0}
          onClick={handleDelete}
        >
          Delete ({selected.size})
        </button>
      </div>
      <TranscriptSilenceBar
        paddingMs={paddingMs}
        minSilenceMs={minSilenceMs}
        silenceCount={doc?.silences.length ?? 0}
        disabled={doc === null}
        onPaddingChange={setPaddingMs}
        onMinSilenceChange={setMinSilenceMs}
        onRemoveSilences={handleSilences}
      />
      {status !== null ? (
        <p className="studio__panel-note" data-testid="transcript-status">
          {status}
        </p>
      ) : null}
      {words.length === 0 ? (
        <p className="studio-bin-empty">Load or import a transcript JSON to edit by text.</p>
      ) : (
        <TranscriptWordList
          words={words}
          selectedWordIds={selected}
          onToggleSelect={(id) => setSelected((prev) => toggleWordId(prev, id))}
          onSeekFlicks={p.onSeekFlicks}
          onMoveWord={(wid, dir) => reorder(swapWordOrder(words, wid, dir))}
          onDropReorder={(srcId, dstId) => reorder(dropWordOrder(words, srcId, dstId))}
        />
      )}
    </div>
  );
}
