import { validateAccountImageFile } from "../brand-kits/image-upload-guard";

export interface MeProfileDto {
  readonly email: string;
  readonly displayName: string;
  readonly mfaEnabled: boolean;
  readonly hasAvatar: boolean;
}

export interface MfaEnrollDto {
  readonly secretBase32: string;
  readonly otpauthUri: string;
  readonly issuer: string;
}

export interface WriteOutcome {
  readonly ok: boolean;
  readonly status: number;
  readonly unavailable: boolean;
}

function isUnavailable(status: number): boolean {
  return status === 404 || status === 501 || status === 503;
}

export async function fetchCurrentUser(): Promise<MeProfileDto | null> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { user?: Record<string, unknown> };
    const u = json.user;
    if (!u || typeof u.email !== "string") return null;
    const displayName =
      typeof u.displayName === "string"
        ? u.displayName
        : typeof u.name === "string"
          ? u.name
          : (u.email.split("@")[0] ?? "");
    return {
      email: u.email,
      displayName,
      mfaEnabled: u.mfaEnabled === true,
      hasAvatar: typeof u.avatarUrl === "string" && u.avatarUrl.length > 0,
    };
  } catch {
    return null;
  }
}

export async function updateDisplayName(displayName: string): Promise<WriteOutcome> {
  try {
    const res = await fetch("/api/profile", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName }),
    });
    return { ok: res.ok, status: res.status, unavailable: isUnavailable(res.status) };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function uploadProfileAvatar(file: File): Promise<WriteOutcome> {
  const check = validateAccountImageFile(file);
  if (!check.ok) {
    return { ok: false, status: check.reason === "too_large" ? 413 : 400, unavailable: false };
  }
  try {
    const res = await fetch("/api/profile/avatar", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": check.mimeType },
      body: file,
    });
    return { ok: res.ok, status: res.status, unavailable: isUnavailable(res.status) };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function changeAccountPassword(
  currentPassword: string,
  newPassword: string,
): Promise<WriteOutcome> {
  try {
    const res = await fetch("/api/profile/change-password", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    return { ok: res.ok, status: res.status, unavailable: isUnavailable(res.status) };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function enrollTotpMfa(): Promise<
  | { readonly ok: true; readonly data: MfaEnrollDto }
  | { readonly ok: false; readonly unavailable: boolean; readonly status: number }
> {
  try {
    const res = await fetch("/api/auth/mfa/enroll", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!res.ok) {
      return { ok: false, unavailable: isUnavailable(res.status), status: res.status };
    }
    const json = (await res.json()) as Partial<MfaEnrollDto>;
    if (
      typeof json.secretBase32 !== "string" ||
      typeof json.otpauthUri !== "string" ||
      typeof json.issuer !== "string"
    ) {
      return { ok: false, unavailable: false, status: 502 };
    }
    return {
      ok: true,
      data: {
        secretBase32: json.secretBase32,
        otpauthUri: json.otpauthUri,
        issuer: json.issuer,
      },
    };
  } catch {
    return { ok: false, unavailable: false, status: 0 };
  }
}

export async function verifyTotpMfa(code: string): Promise<WriteOutcome> {
  try {
    const res = await fetch("/api/auth/mfa/verify", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    return { ok: res.ok, status: res.status, unavailable: isUnavailable(res.status) };
  } catch {
    return { ok: false, status: 0, unavailable: false };
  }
}

export async function fetchJsonRecord(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as unknown;
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : {};
}
