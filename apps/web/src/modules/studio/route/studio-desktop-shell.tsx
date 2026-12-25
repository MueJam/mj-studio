"use client";

import "@muejam/ui/studio.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioEditorStore } from "../../../features/studio/editor-store";
import { SiteStudioShell } from "../../../features/studio/studio-shell";
import type { StudioTheme } from "../../../features/viewport/types";
import type { Locale } from "../../../lib/locale";
import { useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { useCloudProjectSync } from "../runtime-bridge/use-cloud-project-sync";
import { StudioCloudBar } from "./studio-cloud-bar";

export interface StudioDesktopShellProps {
  readonly locale: Locale;
  readonly onReloadCloud: () => void;
}

export function StudioDesktopShell({ locale, onReloadCloud }: StudioDesktopShellProps) {
  const bridge = useStudioBridge();
  const [studioTheme, setStudioTheme] = useState<StudioTheme>("light");
  const rootRef = useRef<HTMLDivElement | null>(null);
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

  // Keep the cloud bar synced with the live Studio theme (zero black-bar-on-light clash).
  useEffect(() => {
    const host = rootRef.current;
    if (host === null) return;
    const syncTheme = () => {
      const el = host.querySelector<HTMLElement>(".studio[data-theme]");
      const t = el?.getAttribute("data-theme");
      setStudioTheme(t === "dark" ? "dark" : "light");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(host, { subtree: true, attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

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
    <div
      ref={rootRef}
      data-surface="studio"
      data-theme={studioTheme}
      className="flex min-h-dvh flex-col bg-paper text-ink"
      data-testid="studio-desktop-shell"
    >
      <StudioCloudBar
        locale={locale}
        title={bridge.project.title}
        source={bridge.source}
        saveState={sync.saveState}
        revision={sync.revision}
        onReload={onReloadCloud}
        onSave={() => void sync.saveNow(storeRef.current)}
      />
      <div className="min-h-0 flex-1">
        <SiteStudioShell
          initialProject={bridge.project}
          locale={locale}
          onStoreReady={handleStoreReady}
          onNavigateBilling={() => window.location.assign(`/${locale}/pricing`)}
          onUploadToCloud={(item, store) => void sync.uploadToCloud(item, store)}
        />
      </div>
    </div>
  );
}
