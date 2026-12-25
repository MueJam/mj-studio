import { useStudioCopy } from "../studio/studio-copy";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineItemView, TimelineTrackView, TimelineTransformView } from "../timeline/types";
import type { AudioDuckingConfig } from "./ducking-config";
import { InspectorAudioSection } from "./inspector-audio-section";
import { InspectorCaptionSection } from "./inspector-caption-section";
import { InspectorTransformSection } from "./inspector-transform-section";

export interface InspectorPanelProps {
  readonly track: TimelineTrackView | null;
  readonly trackDisplayName?: string;
  readonly item: TimelineItemView | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly canExtractAudio: boolean;
  readonly ducking: AudioDuckingConfig;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onCommitSpeed: (clipId: string, speed: number) => void;
  readonly onCommitGain: (clipId: string, gainLinear: number, audioMuted?: boolean) => void;
  readonly onCommitCaptionText: (clipId: string, text: string) => void;
  readonly onCommitCaptionStyle: (clipId: string, fontFamily: string, fontSizePx: number) => void;
  readonly onExtractAudio: (clipId: string) => void;
  readonly onExportWav?: (clipId: string) => void;
  readonly onUpdateDucking: (patch: Partial<AudioDuckingConfig>) => void;
}

function resolveKind(track: TimelineTrackView | null, item: TimelineItemView) {
  if (item.mediaKind !== undefined) return item.mediaKind;
  if (track?.kind === "audio") return "audio";
  if (track?.kind === "caption") return "caption";
  return "video";
}

function formatTrackLabel(track: TimelineTrackView | null, displayName?: string): string {
  if (track === null) return "Bin";
  const base =
    displayName ?? (track.kind === "main" && track.label === "Main" ? "Video 1" : track.label);
  const tags = [track.locked ? "locked" : null, track.hidden ? "hidden" : null].filter(Boolean);
  return tags.length > 0 ? `${base} (${tags.join(", ")})` : base;
}

function QuickExtractAction(p: {
  readonly itemId: string;
  readonly soundRemoved: boolean;
  readonly disabled: boolean;
  readonly canExtractAudio: boolean;
  readonly onExtractAudio: (clipId: string) => void;
}) {
  const copy = useStudioCopy();
  return (
    <div className="studio-insp-quick">
      {p.soundRemoved ? (
        <p className="studio__panel-note" data-testid="insp-sound-removed">
          {copy.soundRemoved}
        </p>
      ) : (
        <button
          type="button"
          className="studio-tl-btn"
          data-testid="insp-extract-audio"
          disabled={p.disabled || !p.canExtractAudio}
          onClick={() => p.onExtractAudio(p.itemId)}
        >
          {copy.extractAudio}
        </button>
      )}
    </div>
  );
}

export function InspectorPanel(props: InspectorPanelProps) {
  const copy = useStudioCopy();
  const { item, track, fpsNum, fpsDen } = props;
  if (item === null || item.kind !== "clip") {
    return <p className="studio__panel-text">{copy.selectClipPrompt}</p>;
  }
  const disabled = track?.locked === true;
  const kind = resolveKind(track, item);
  const typedItem = { ...item, mediaKind: kind };
  const soundRemoved = item.hasEmbeddedAudio === false || item.audioMuted === true;
  const hasAudio = kind === "audio" || kind === "video";
  const exportProp = props.onExportWav !== undefined ? { onExportWav: props.onExportWav } : {};
  return (
    <div className="studio-insp" data-testid="inspector-panel" data-clip-id={item.id}>
      <dl className="studio__facts">
        <div>
          <dt>{copy.clip}</dt>
          <dd>{item.label}</dd>
        </div>
        <div>
          <dt>{copy.track}</dt>
          <dd>{formatTrackLabel(track, props.trackDisplayName)}</dd>
        </div>
        <div>
          <dt>{copy.duration}</dt>
          <dd>{formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)}</dd>
        </div>
      </dl>
      {kind === "video" ? (
        <QuickExtractAction
          itemId={item.id}
          soundRemoved={soundRemoved}
          disabled={disabled}
          canExtractAudio={props.canExtractAudio}
          onExtractAudio={props.onExtractAudio}
        />
      ) : null}
      {disabled ? (
        <p className="studio__panel-note" role="status">
          Track is locked — unlock it to edit.
        </p>
      ) : null}
      {kind !== "audio" ? (
        <details className="studio-insp-details">
          <summary>{copy.transformAndSpeed}</summary>
          <InspectorTransformSection
            item={typedItem}
            disabled={disabled}
            onCommitTransform={props.onCommitTransform}
            onCommitSpeed={props.onCommitSpeed}
          />
        </details>
      ) : null}
      {hasAudio ? (
        <details className="studio-insp-details">
          <summary>{copy.audioAndDucking}</summary>
          <InspectorAudioSection
            item={typedItem}
            disabled={disabled}
            canExtractAudio={props.canExtractAudio}
            ducking={props.ducking}
            onCommitGain={props.onCommitGain}
            onExtractAudio={props.onExtractAudio}
            onUpdateDucking={props.onUpdateDucking}
            {...exportProp}
          />
        </details>
      ) : null}
      {kind === "caption" ? (
        <details className="studio-insp-details" open>
          <summary>Caption</summary>
          <InspectorCaptionSection
            item={typedItem}
            disabled={disabled}
            onCommitCaptionText={props.onCommitCaptionText}
            onCommitCaptionStyle={props.onCommitCaptionStyle}
          />
        </details>
      ) : null}
    </div>
  );
}
