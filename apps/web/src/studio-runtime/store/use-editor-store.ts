"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";

export function useEditorStore(store: StudioEditorStore): EditorSnapshot {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    void store.initialize().catch(() => undefined);
  }, [store]);
  return snapshot;
}
