"use client";

import { lazy, Suspense, useRef, useState } from "react";
import type { Locale } from "../../../lib/locale";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import type { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import styles from "../../../styles/studio/studio-layout.module.css";
import type { CloudSaveState } from "../runtime-bridge/use-cloud-project-sync";
import { StudioCopyProvider } from "./copy";
import { StudioNotifications } from "./studio-notifications";
import { StudioRail } from "./studio-rail";
import { downloadProjectJson } from "./studio-shell-utils";
import { StudioTopbar } from "./studio-topbar";
import { StudioWorkspaceBody } from "./studio-workspace-body";
import { useStudioShellSession } from "./use-studio-shell-session";

const LazyExportModal = lazy(() => import("../modals/export-modal"));
const LazyDiffModal = lazy(() => import("../modals/diff-modal"));

export interface StudioChromeShellProps {
  readonly locale: Locale;
  readonly initialProject: StudioProjectDocument;
  readonly source: "seed" | "opfs" | "cloud";
  readonly saveState: CloudSaveState;
  readonly revision: number;
  readonly onReloadCloud: () => void;
  readonly onSaveCloud: (store: StudioEditorStore) => void;
  readonly onUploadToCloud?: (item: StudioMediaBinItem, store: StudioEditorStore) => void;
  readonly onStoreReady?: (store: StudioEditorStore) => void;
  readonly onNavigateBilling?: () => void;
}

function useLazyModalSlot() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  return {
    open,
    mounted,
    show: () => {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMounted(true);
      setOpen(true);
    },
    hide: () => {
      setOpen(false);
      queueMicrotask(() => openerRef.current?.focus());
    },
  };
}

export function StudioChromeShell(p: StudioChromeShellProps) {
  const { copy, store, editor, bridge, state, drop, controller } = useStudioShellSession(
    p.locale,
    p.initialProject,
    p.onStoreReady,
  );
  const exportSlot = useLazyModalSlot();
  const diffSlot = useLazyModalSlot();
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;

  const copyJson = () => {
    void navigator.clipboard?.writeText(JSON.stringify(editor.project, null, 2));
    state.announce(copy.topbar.copiedJson);
  };

  return (
    <StudioCopyProvider locale={p.locale}>
      <div
        className={styles.workspace}
        data-surface="studio"
        data-theme={state.theme}
        data-testid="studio-workspace"
        data-save-state={editor.saveState}
        data-render-count={String(renderCountRef.current)}
        {...drop.handlers}
      >
        <div className={styles.window}>
          <StudioRail
            locale={p.locale}
            activeTab={state.activeBinTab}
            theme={state.theme}
            shortcutsOn={state.shortcutsOn}
            onSelectTab={state.setActiveBinTab}
            onToggleTheme={state.toggleTheme}
            onToggleShortcuts={state.toggleShortcuts}
            onAnnounce={state.announce}
          />
          <div className={styles.main}>
            <StudioTopbar
              locale={p.locale}
              projectId={editor.project.id}
              title={editor.project.title}
              source={p.source}
              saveState={p.saveState}
              revision={p.revision}
              onReloadCloud={p.onReloadCloud}
              onSaveCloud={() => p.onSaveCloud(store)}
              onAddOverlay={() => controller.addTrack("overlay")}
              onAddCaption={() => controller.addTrack("caption")}
              onAddBookmark={() => controller.addBookmark()}
              onOpenDiff={diffSlot.show}
              onOpenExport={exportSlot.show}
              onCopyJson={copyJson}
              onDownloadJson={() => downloadProjectJson(editor.project)}
              {...(p.onNavigateBilling !== undefined
                ? { onNavigateBilling: p.onNavigateBilling }
                : {})}
              onAnnounce={state.announce}
            />
            <StudioWorkspaceBody
              store={store}
              editor={editor}
              bridge={bridge}
              controller={controller}
              state={state}
              onImportFiles={drop.importFiles}
              {...(p.onUploadToCloud !== undefined ? { onUploadToCloud: p.onUploadToCloud } : {})}
            />
          </div>
        </div>
        <StudioNotifications
          dragging={drop.dragging}
          announcement={state.announcement}
          toast={state.toast}
          onDismissToast={state.dismissToast}
        />
        {exportSlot.mounted ? (
          <Suspense fallback={null}>
            <LazyExportModal
              open={exportSlot.open}
              onAnnounce={state.announce}
              onClose={exportSlot.hide}
            />
          </Suspense>
        ) : null}
        {diffSlot.mounted ? (
          <Suspense fallback={null}>
            <LazyDiffModal open={diffSlot.open} onClose={diffSlot.hide} />
          </Suspense>
        ) : null}
      </div>
    </StudioCopyProvider>
  );
}
