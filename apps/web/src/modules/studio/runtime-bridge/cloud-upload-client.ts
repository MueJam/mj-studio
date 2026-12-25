export interface CloudUploadProgress {
  readonly loadedBytes: number;
  readonly totalBytes: number;
  readonly percent: number;
}

export interface UploadLocalAssetParams {
  readonly projectId: string;
  readonly blob: Blob;
  readonly mediaType: "video" | "image" | "audio";
  readonly contentType: string;
  readonly durationFlicks?: number;
  readonly masterW?: number;
  readonly masterH?: number;
  readonly onProgress?: (progress: CloudUploadProgress) => void;
  readonly fetchImpl?: typeof fetch;
  readonly putImpl?: (
    url: string,
    blob: Blob,
    headers: Readonly<Record<string, string>>,
    onProgress?: (progress: CloudUploadProgress) => void,
  ) => Promise<number>;
}

export type CloudUploadResult =
  | {
      readonly ok: true;
      readonly assetId: string;
      readonly r2Key: string;
      readonly cloudProxyUrl: string;
      readonly alreadyUploaded: boolean;
    }
  | { readonly ok: false; readonly code: string; readonly message: string };

interface PresignResponseBody {
  readonly alreadyUploaded?: boolean;
  readonly uploadUrl?: string;
  readonly r2Key?: string;
  readonly requiredHeaders?: Readonly<Record<string, string>>;
  readonly asset?: { readonly id: string; readonly r2Key?: string };
}

async function sha256HexFromBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function defaultXhrPut(
  url: string,
  blob: Blob,
  headers: Readonly<Record<string, string>>,
  onProgress?: (progress: CloudUploadProgress) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() !== "content-length" && k.toLowerCase() !== "host") {
        xhr.setRequestHeader(k, v);
      }
    }
    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || onProgress === undefined) return;
      onProgress({
        loadedBytes: evt.loaded,
        totalBytes: evt.total,
        percent: Math.min(100, Math.round((evt.loaded / Math.max(1, evt.total)) * 100)),
      });
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("Direct cloud upload failed."));
    xhr.onabort = () => reject(new Error("Direct cloud upload aborted."));
    xhr.send(blob);
  });
}

function buildSafeProxyUrl(assetId: string): string {
  return `/api/asset-proxy/${encodeURIComponent(assetId)}`;
}

function buildMetaPayload(params: UploadLocalAssetParams, assetSha256: string) {
  return {
    projectId: params.projectId,
    assetSha256,
    mediaType: params.mediaType,
    contentType: params.contentType,
    sizeBytes: params.blob.size,
    ...(params.durationFlicks !== undefined ? { durationFlicks: params.durationFlicks } : {}),
    ...(params.masterW !== undefined ? { masterW: params.masterW } : {}),
    ...(params.masterH !== undefined ? { masterH: params.masterH } : {}),
  };
}

function postJson(fetchImpl: typeof fetch, path: string, payload: unknown): Promise<Response> {
  return fetchImpl(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function finalizeCloudUpload(
  fetchImpl: typeof fetch,
  metaPayload: unknown,
  fallbackKey: string,
): Promise<CloudUploadResult> {
  const completeRes = await postJson(fetchImpl, "/api/upload/complete", metaPayload);
  if (!completeRes.ok) {
    return {
      ok: false,
      code: "complete_failed",
      message: `Cloud verification failed (HTTP ${completeRes.status}).`,
    };
  }
  const completed = (await completeRes.json()) as {
    readonly asset?: { readonly id: string; readonly r2Key?: string };
  };
  const assetId = completed.asset?.id ?? "";
  if (assetId.length === 0) {
    return {
      ok: false,
      code: "missing_asset_id",
      message: "Upload verification returned no asset id.",
    };
  }
  return {
    ok: true,
    assetId,
    r2Key: completed.asset?.r2Key ?? fallbackKey,
    cloudProxyUrl: buildSafeProxyUrl(assetId),
    alreadyUploaded: false,
  };
}

function resolveAlreadyUploaded(presign: PresignResponseBody): CloudUploadResult | null {
  if (presign.alreadyUploaded !== true || !presign.asset?.id) return null;
  return {
    ok: true,
    assetId: presign.asset.id,
    r2Key: presign.asset.r2Key ?? presign.r2Key ?? "",
    cloudProxyUrl: buildSafeProxyUrl(presign.asset.id),
    alreadyUploaded: true,
  };
}

/**
 * Explicit local-first -> Wasabi S3 direct upload flow matching `upload-compat.ts`.
 * NEVER invoked automatically on drop/import; called only from the user's "Upload to Cloud" button.
 */
export async function uploadLocalAssetToCloud(
  params: UploadLocalAssetParams,
): Promise<CloudUploadResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const putImpl = params.putImpl ?? defaultXhrPut;
  const metaPayload = buildMetaPayload(params, await sha256HexFromBlob(params.blob));

  const presignRes = await postJson(fetchImpl, "/api/upload/presign", metaPayload);
  if (!presignRes.ok) {
    return {
      ok: false,
      code: "presign_failed",
      message: `Cloud presign failed (HTTP ${presignRes.status}).`,
    };
  }
  const presign = (await presignRes.json()) as PresignResponseBody;
  const existing = resolveAlreadyUploaded(presign);
  if (existing !== null) return existing;
  if (!presign.uploadUrl || !presign.r2Key) {
    return { ok: false, code: "invalid_presign", message: "Missing presigned upload URL." };
  }
  const headers = presign.requiredHeaders ?? { "content-type": params.contentType };
  const putStatus = await putImpl(presign.uploadUrl, params.blob, headers, params.onProgress);
  if (putStatus < 200 || putStatus >= 300) {
    return {
      ok: false,
      code: "put_failed",
      message: `Direct cloud upload failed (HTTP ${putStatus}).`,
    };
  }
  return finalizeCloudUpload(fetchImpl, metaPayload, presign.r2Key);
}

/**
 * Updates matching timeline clip media references in place after an explicit Cloud upload completes.
 */
export function upgradeLocalRefsToCloud<
  T extends {
    readonly localMediaId?: string;
    readonly url?: string;
    readonly audioUrl?: string;
    readonly storageMode: "local" | "cloud";
    readonly uploadStatus?: "local" | "uploading" | "done" | "error";
  },
>(
  refs: Readonly<Record<string, T>>,
  localMediaId: string,
  cloudProxyUrl: string,
  isAudio: boolean,
): Record<string, T> {
  const next: Record<string, T> = {};
  for (const [clipId, ref] of Object.entries(refs)) {
    if (ref.localMediaId !== localMediaId) {
      next[clipId] = ref;
      continue;
    }
    next[clipId] = {
      ...ref,
      storageMode: "cloud",
      uploadStatus: "done",
      ...(isAudio ? { audioUrl: cloudProxyUrl } : { url: cloudProxyUrl }),
    };
  }
  return next;
}
