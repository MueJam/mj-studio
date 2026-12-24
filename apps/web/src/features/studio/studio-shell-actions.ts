import type { AudioDuckingConfig } from "../inspector/ducking-config";
import type { TimelineTransformView } from "../timeline/types";
import type { StudioEditorStore } from "./editor-store";

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function createInspectorCallbacks(
  store: StudioEditorStore,
  setSelectedClipId: (clipId: string | null) => void,
  announce: (msg: string) => void,
) {
  return {
    onCommitTransform: (id: string, next: TimelineTransformView) => {
      void store.setClipTransformValuesAction(id, next);
    },
    onCommitSpeed: (id: string, speed: number) => {
      void store.setClipSpeedAction(id, speed);
    },
    onCommitGain: (id: string, gain: number, muted?: boolean) => {
      void store.setClipGainAction(id, gain, muted);
    },
    onCommitCaptionText: (id: string, text: string) => {
      void store.setClipCaptionTextAction(id, text);
    },
    onCommitCaptionStyle: (id: string, fam: string, px: number) => {
      void store.setClipCaptionStyleAction(id, fam, px);
    },
    onExtractAudio: (id: string) => {
      void store.extractAudioFromClipAction(id).then((extractedId) => {
        if (extractedId !== null) {
          setSelectedClipId(extractedId);
          announce("Extracted audio to audio track.");
        } else {
          announce("Could not extract audio from this clip.");
        }
      });
    },
    onExportWav: (id: string) => {
      void store
        .exportClipWavAction(id)
        .then((res) => {
          if (res === null) {
            announce("No imported audio source available for WAV export.");
            return;
          }
          downloadBlob(res.blob, res.fileName);
          announce(`Exported ${res.fileName}.`);
        })
        .catch((err: unknown) => {
          announce(err instanceof Error ? err.message : "WAV export failed.");
        });
    },
    onUpdateDucking: (patch: Partial<AudioDuckingConfig>) => {
      void store.setAudioDuckingAction(patch);
    },
  };
}
