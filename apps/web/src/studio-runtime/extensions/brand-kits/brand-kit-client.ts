import { type BrandKit, validateBrandKit } from "@muejam/sdk";

export const MAX_BRAND_LOGO_BYTES = 256 * 1024;
export const LOCAL_BRAND_KITS_KEY = "muejam.brandkits.v1";
const MAX_LOCAL_KITS = 16;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP_RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP_TAG = [0x57, 0x45, 0x42, 0x50];

export type LogoPrecheckResult =
  | { readonly ok: true; readonly mimeType: "image/png" | "image/webp" }
  | { readonly ok: false; readonly error: string };

function hasWebpMagic(bytes: Uint8Array): boolean {
  return WEBP_RIFF.every((b, i) => bytes[i] === b) && WEBP_TAG.every((b, i) => bytes[8 + i] === b);
}

/** Pre-validates logo magic bytes & size client-side (`<= 256 KiB`, PNG/WebP only; blocks SVG). */
export function validateLogoFilePreUpload(
  bytes: Uint8Array,
  declaredMime: string,
): LogoPrecheckResult {
  const mime = declaredMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime !== "image/png" && mime !== "image/webp") {
    return { ok: false, error: "Logo must be PNG or WebP (SVG is not allowed)." };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BRAND_LOGO_BYTES) {
    return { ok: false, error: "Logo must be between 1 byte and 256 KiB." };
  }
  if (mime === "image/png") {
    return PNG_MAGIC.every((b, i) => bytes[i] === b)
      ? { ok: true, mimeType: "image/png" }
      : { ok: false, error: "Invalid PNG signature." };
  }
  return hasWebpMagic(bytes)
    ? { ok: true, mimeType: "image/webp" }
    : { ok: false, error: "Invalid WebP signature." };
}

export interface BrandKitClientOptions {
  readonly fetchImpl?: typeof fetch;
}

function readLocalKits(): readonly BrandKit[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LOCAL_BRAND_KITS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_LOCAL_KITS)
      .filter(
        (k): k is BrandKit =>
          k !== null && typeof k === "object" && validateBrandKit(k as BrandKit).ok,
      );
  } catch {
    return [];
  }
}

function writeLocalKits(kits: readonly BrandKit[]): void {
  if (typeof localStorage === "undefined") return;
  const sanitized = kits.slice(0, MAX_LOCAL_KITS).map(({ logoAsset: _l, ...rest }) => rest);
  try {
    localStorage.setItem(LOCAL_BRAND_KITS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors.
  }
}

function unwrapBrandKitRecord(raw: unknown): BrandKit | null {
  if (raw === null || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const normalized = {
    ...obj,
    fonts: obj.fonts ?? obj.fontsJson,
    palette: obj.palette ?? obj.paletteJson,
    captionPreset: obj.captionPreset ?? obj.captionPresetJson,
  };
  return validateBrandKit(normalized as BrandKit).ok ? (normalized as BrandKit) : null;
}

function isOfflineStatus(status: number): boolean {
  return status === 401 || status === 404 || status === 503;
}

export function createBrandKitClient(options: BrandKitClientOptions = {}) {
  const fetchFn = options.fetchImpl ?? fetch;

  function listLocal(): readonly BrandKit[] {
    return readLocalKits();
  }

  async function list(): Promise<readonly BrandKit[]> {
    try {
      const res = await fetchFn("/api/brand-kits", { credentials: "include" });
      if (res.ok) {
        const json = (await res.json()) as { brandKits?: unknown[] };
        return (json.brandKits ?? [])
          .map(unwrapBrandKitRecord)
          .filter((k): k is BrandKit => k !== null);
      }
      if (!isOfflineStatus(res.status)) return readLocalKits();
    } catch {
      // Offline / signed-out fallback.
    }
    return readLocalKits();
  }

  async function create(
    kit: BrandKit,
  ): Promise<
    { readonly ok: true; readonly kit: BrandKit } | { readonly ok: false; readonly error: string }
  > {
    const check = validateBrandKit(kit);
    if (!check.ok) return { ok: false, error: check.errors[0] ?? "Invalid brand kit." };
    try {
      const res = await fetchFn("/api/brand-kits", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: kit.name,
          fontsJson: kit.fonts,
          paletteJson: kit.palette,
          captionPresetJson: kit.captionPreset,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { brandKit?: unknown };
        const unwrapped = unwrapBrandKitRecord(data.brandKit);
        return { ok: true, kit: unwrapped ?? kit };
      }
      if (!isOfflineStatus(res.status)) {
        return { ok: false, error: `Could not save brand kit (HTTP ${res.status}).` };
      }
    } catch {
      // Save locally when offline / signed out.
    }
    writeLocalKits([kit, ...readLocalKits().filter((k) => k.id !== kit.id)]);
    return { ok: true, kit };
  }

  async function remove(id: string): Promise<boolean> {
    try {
      const res = await fetchFn(`/api/brand-kits/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) return true;
      if (!isOfflineStatus(res.status)) return false;
    } catch {
      // Fall through to local delete.
    }
    writeLocalKits(readLocalKits().filter((k) => k.id !== id));
    return true;
  }

  async function uploadLogo(
    id: string,
    bytes: Uint8Array,
    declaredMime: string,
  ): Promise<
    { readonly ok: true; readonly logoUrl: string } | { readonly ok: false; readonly error: string }
  > {
    const check = validateLogoFilePreUpload(bytes, declaredMime);
    if (!check.ok) return check;
    try {
      const res = await fetchFn(`/api/brand-kits/${encodeURIComponent(id)}/logo`, {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": check.mimeType },
        body: bytes.slice(),
      });
      if (res.ok) {
        const data = (await res.json()) as { logoUrl?: string };
        return {
          ok: true,
          logoUrl: data.logoUrl ?? `/api/brand-kits/${encodeURIComponent(id)}/logo`,
        };
      }
      return { ok: false, error: `Logo upload failed (HTTP ${res.status}).` };
    } catch {
      return { ok: false, error: "Network error uploading logo." };
    }
  }

  return { listLocal, list, create, remove, uploadLogo };
}
