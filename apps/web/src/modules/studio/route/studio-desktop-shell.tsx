"use client";

import { useCallback, useEffect, useRef } from "react";
import type { Locale } from "../../../lib/locale";
import type { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import { StudioChromeShell } from "../chrome/studio-chrome-shell";
import { useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { useCloudProjectSync } from "../runtime-bridge/use-cloud-project-sync";

export interface StudioDesktopShellProps {
  readonly locale: Locale;
  readonly onReloadCloud: () => void;
}

export function StudioDesktopShell({ locale, onReloadCloud }: StudioDesktopShellProps) {
  const bridge = useStudioBridge();
  const storeRef = useRef<StudioEditorStore | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sync = useCloudProjectSync({
    projectId: bridge.project.id,
    source: bridge.source,
    initialRevision: bridge.cloudRevision,
    initialRawBlocksJson: bridge.rawBlocksJson,
    initialClipMediaRefs: bridge.clipMediaRefs,
  });
  const saveNowRef = useRef(sync.saveNow);
  saveNowRef.current = sync.saveNow;

  const handleStoreReady = useCallback(
    (store: StudioEditorStore) => {
      storeRef.current = store;
      unsubRef.current?.();
      if (bridge.source !== "cloud") return;
      unsubRef.current = store.subscribe(() => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => void saveNowRef.current(storeRef.current), 2_500);
      });
    },
    [bridge.source],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      unsubRef.current?.();
    };
  }, []);

  return (
    <div data-testid="studio-desktop-shell">
      <StudioChromeShell
        locale={locale}
        initialProject={bridge.project}
        source={bridge.source}
        saveState={sync.saveState}
        revision={sync.revision}
        onReloadCloud={onReloadCloud}
        onSaveCloud={(store) => void sync.saveNow(store)}
        onStoreReady={handleStoreReady}
        onNavigateBilling={() => window.location.assign(`/${locale}/pricing`)}
        onUploadToCloud={(item, store) => void sync.uploadToCloud(item, store)}
      />
    </div>
  );
}
