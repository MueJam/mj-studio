import type { CapabilityWarningCode } from "@muejam/media-engine/capabilities";
import type { RefObject } from "react";
import type { IStudioPlaybackBridge, StudioBinTab } from "../viewport/types";
import type { useStudioShell } from "../viewport/use-studio-shell";
import type { StudioEditorStore } from "./editor-store";
import type { EditorSnapshot } from "./editor-store-types";
import type { TimelineToolbarActions } from "./studio-timeline-toolbar";
import type { TimelineController } from "./timeline-controller";
import type { MediaDropState } from "./use-media-drop";

export type StudioShellState = ReturnType<typeof useStudioShell>;

export interface StudioShellViewProps {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly shell: StudioShellState;
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly actions: TimelineToolbarActions;
  readonly drop: MediaDropState;
  readonly projectMenuOpen: boolean;
  readonly warnings: readonly CapabilityWarningCode[];
  readonly billing: { readonly onNavigateBilling?: () => void };
  readonly locale?: "en" | "ar";
  readonly onUploadToCloud?: (itemId: string) => void;
  readonly onProjectMenuOpenChange: (open: boolean) => void;
  readonly onRailTab: (tab: StudioBinTab) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onCopyProject: () => void;
  readonly onDownloadProject: () => void;
  readonly onDismissWarnings: () => void;
}
