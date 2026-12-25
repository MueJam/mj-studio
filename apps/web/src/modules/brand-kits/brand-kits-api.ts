import { type AllowedImageMime, validateAccountImageFile } from "./image-upload-guard";

export interface BrandKitRecord {
  readonly id: string;
  readonly name: string;
  readonly hasLogo: boolean;
  readonly fontsJson: Readonly<Record<string, unknown>>;
  readonly paletteJson: Readonly<Record<string, unknown>>;
  readonly captionPresetJson: Readonly<Record<string, unknown>>;
}

export interface BrandKitPayload {
  readonly name: string;
  readonly fontsJson: Readonly<Record<string, unknown>>;
  readonly paletteJson: Readonly<Record<string, unknown>>;
  readonly captionPresetJson: Readonly<Record<string, unknown>>;
}

export type BrandKitListOutcome =
  | { readonly status: "ok"; readonly brandKits: readonly BrandKitRecord[] }
  | { readonly status: "unavailable" }
  | { readonly status: "error"; readonly httpStatus: number };

export type BrandKitWriteOutcome<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly unavailable: boolean };

function isUnavailableStatus(status: number): boolean {
  return status === 404 || status === 501 || status === 503;
}

function normalizeKit(raw: Record<string, unknown>): BrandKitRecord | null {
  if (typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  const fontsJson =
    raw.fontsJson && typeof raw.fontsJson === "object"
      ? (raw.fontsJson as Record<string, unknown>)
      : {};
  const paletteJson =
    raw.paletteJson && typeof raw.paletteJson === "object"
      ? (raw.paletteJson as Record<string, unknown>)
      : {};
  const captionPresetJson =
    raw.captionPresetJson && typeof raw.captionPresetJson === "object"
      ? (raw.captionPresetJson as Record<string, unknown>)
      : {};
  const hasLogo =
    raw.hasLogo === true || (typeof raw.logoR2Key === "string" && raw.logoR2Key.length > 0);
  return { id: raw.id, name: raw.name, hasLogo, fontsJson, paletteJson, captionPresetJson };
}

export async function listBrandKits(): Promise<BrandKitListOutcome> {
  try {
    const res = await fetch("/api/brand-kits", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (isUnavailableStatus(res.status)) return { status: "unavailable" };
    if (!res.ok) return { status: "error", httpStatus: res.status };
    const json = (await res.json()) as { brandKits?: unknown };
    const list = Array.isArray(json.brandKits) ? json.brandKits : [];
    const brandKits = list
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map(normalizeKit)
      .filter((kit): kit is BrandKitRecord => kit !== null);
    return { status: "ok", brandKits };
  } catch {
    return { status: "error", httpStatus: 0 };
  }
}

export async function createBrandKit(
  payload: BrandKitPayload,
): Promise<BrandKitWriteOutcome<BrandKitRecord>> {
  return mutateKit("/api/brand-kits", "POST", payload);
}

export async function updateBrandKit(
  id: string,
  payload: Partial<BrandKitPayload>,
): Promise<BrandKitWriteOutcome<BrandKitRecord>> {
  return mutateKit(`/api/brand-kits/${encodeURIComponent(id)}`, "PATCH", payload);
}

async function mutateKit(
  url: string,
  method: "POST" | "PATCH",
  payload: unknown,
): Promise<BrandKitWriteOutcome<BrandKitRecord>> {
  try {
    const res = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, unavailable: isUnavailableStatus(res.status) };
    }
    const json = (await res.json()) as { brandKit?: Record<string, unknown> };
    const kit = json.brandKit ? normalizeKit(json.brandKit) : null;
    if (kit === null) return { ok: false, status: 502, unavailable: false };
    return { ok: true, data: kit };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function deleteBrandKit(id: string): Promise<BrandKitWriteOutcome<boolean>> {
  try {
    const res = await fetch(`/api/brand-kits/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, unavailable: isUnavailableStatus(res.status) };
    }
    return { ok: true, data: true };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function uploadBrandKitLogo(
  id: string,
  file: File,
): Promise<BrandKitWriteOutcome<{ readonly mimeType: AllowedImageMime }>> {
  const check = validateAccountImageFile(file);
  if (!check.ok) {
    return {
      ok: false,
      status: check.reason === "too_large" ? 413 : 400,
      unavailable: false,
    };
  }
  try {
    const res = await fetch(`/api/brand-kits/${encodeURIComponent(id)}/logo`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": check.mimeType },
      body: file,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, unavailable: isUnavailableStatus(res.status) };
    }
    return { ok: true, data: { mimeType: check.mimeType } };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}
