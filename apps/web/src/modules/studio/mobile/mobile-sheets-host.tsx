"use client";

import { MobileExportSheet } from "./mobile-export-sheet";
import { MobileInspectorSheet } from "./mobile-inspector-sheet";
import { MobileMediaSheet } from "./mobile-media-sheet";
import { MobileTracksSheet } from "./mobile-tracks-sheet";
import type { useMobileStudioSession } from "./use-mobile-studio-session";

export interface MobileSheetsHostProps {
  readonly session: ReturnType<typeof useMobileStudioSession>;
}

/** Keeps each bottom sheet mounted after first open so `<dialog>` focus restoration stays intact. */
export function MobileSheetsHost({ session: s }: MobileSheetsHostProps) {
  return (
    <>
      {s.mountedSheets.inspector ? (
        <MobileInspectorSheet
          open={s.activeSheet === "inspector"}
          copy={s.copy}
          model={s.editor.project.timeline}
          track={s.selectedTrack}
          item={s.selectedItem}
          aspectId={s.aspectId}
          previewQuality={s.previewQuality}
          controller={s.controller}
          onAspectChange={s.setAspectId}
          onQualityChange={s.setPreviewQuality}
          onClose={s.closeSheet}
        />
      ) : null}
      {s.mountedSheets.tracks ? (
        <MobileTracksSheet
          open={s.activeSheet === "tracks"}
          copy={s.copy}
          tracks={s.editor.project.timeline.tracks}
          controller={s.controller}
          onClose={s.closeSheet}
        />
      ) : null}
      {s.mountedSheets.media ? (
        <MobileMediaSheet
          open={s.activeSheet === "media"}
          copy={s.copy}
          binItems={s.editor.project.binItems}
          onImportFiles={s.importFiles}
          onAppendMedia={s.appendMedia}
          onUploadToCloud={(item) => void s.sync.uploadToCloud(item, s.store)}
          onClose={s.closeSheet}
        />
      ) : null}
      {s.mountedSheets.export ? (
        <MobileExportSheet
          open={s.activeSheet === "export"}
          copy={s.copy}
          project={s.editor.project}
          onClose={s.closeSheet}
        />
      ) : null}
    </>
  );
}
