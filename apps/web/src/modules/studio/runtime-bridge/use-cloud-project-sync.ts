"use client";

import { useCallback, useRef, useState } from "react";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import type { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import { saveCloudProjectBlocks } from "./cloud-project-adapter";
import { upgradeLocalRefsToCloud, uploadLocalAssetToCloud } from "./cloud-upload-client";
import type { ClipMediaRef } from "./legacy-blocks-types";

export type CloudSaveState = "idle" | "saving" | "saved" | "conflict" | "error";

export interface UseCloudProjectSyncInput {
  readonly projectId: string;
  readonly source: "seed" | "opfs" | "cloud";
  readonly initialRevision: number;
  readonly initialRawBlocksJson: Readonly<Record<string, unknown>>;
  readonly initialClipMediaRefs: Readonly<Record<string, ClipMediaRef>>;
}

function inferMediaType(kind: StudioMediaBinItem["kind"]): "audio" | "image" | "video" {
  if (kind === "audio") return "audio";
  return kind === "image" ? "image" : "video";
}

function buildUploadParams(
  projectId: string,
  item: StudioMediaBinItem,
  blob: Blob,
  store: StudioEditorStore,
) {
  return {
    projectId,
    blob,
    mediaType: inferMediaType(item.kind),
    contentType: item.mimeType ?? blob.type ?? "application/octet-stream",
    durationFlicks: item.durationFlicks,
    ...(item.widthPx !== undefined ? { masterW: item.widthPx } : {}),
    ...(item.heightPx !== undefined ? { masterH: item.heightPx } : {}),
    onProgress: (p: { readonly percent: number }) =>
      store.updateBinItemLocalState(item.id, {
        uploadStatus: "uploading",
        uploadProgressPct: p.percent,
      }),
  };
}

export function useCloudProjectSync(input: UseCloudProjectSyncInput) {
  const [saveState, setSaveState] = useState<CloudSaveState>("idle");
  const [revision, setRevision] = useState(input.initialRevision);
  const [conflictRev, setConflictRev] = useState<number | null>(null);
  const rawBlocksRef = useRef<Readonly<Record<string, unknown>>>(input.initialRawBlocksJson);
  const refsRef = useRef<Readonly<Record<string, ClipMediaRef>>>(input.initialClipMediaRefs);
  const revRef = useRef(input.initialRevision);

  const saveNow = useCallback(
    async (store: StudioEditorStore | null): Promise<void> => {
      if (input.source !== "cloud" || store === null) return;
      setSaveState("saving");
      const doc = store.getSnapshot().project;
      const result = await saveCloudProjectBlocks(input.projectId, doc, {
        expectedRevision: revRef.current,
        prevBlocksJson: rawBlocksRef.current,
        clipMediaRefs: refsRef.current,
      });
      if (result.kind === "ok") {
        revRef.current = result.revision;
        rawBlocksRef.current = result.blocksJson;
        setRevision(result.revision);
        setConflictRev(null);
        setSaveState("saved");
        return;
      }
      if (result.kind === "conflict") {
        setConflictRev(result.serverRevision);
        setSaveState("conflict");
        return;
      }
      setSaveState("error");
    },
    [input.projectId, input.source],
  );

  const uploadToCloud = useCallback(
    async (item: StudioMediaBinItem, store: StudioEditorStore): Promise<void> => {
      if (item.sourceBlob === undefined) return;
      const params = buildUploadParams(input.projectId, item, item.sourceBlob, store);
      store.updateBinItemLocalState(item.id, { uploadStatus: "uploading", uploadProgressPct: 0 });
      const res = await uploadLocalAssetToCloud(params);
      if (!res.ok) {
        store.updateBinItemLocalState(item.id, { uploadStatus: "error" });
        return;
      }
      const localKey = item.localMediaId ?? item.id;
      refsRef.current = upgradeLocalRefsToCloud(
        refsRef.current,
        localKey,
        res.cloudProxyUrl,
        params.mediaType === "audio",
      );
      store.updateBinItemLocalState(item.id, {
        storageMode: "cloud",
        uploadStatus: "done",
        uploadProgressPct: 100,
      });
      await saveNow(store);
    },
    [input.projectId, saveNow],
  );

  return {
    saveState,
    revision,
    conflictRev,
    saveNow,
    uploadToCloud,
  };
}
