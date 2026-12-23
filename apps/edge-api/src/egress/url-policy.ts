const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMERIC_HOST_PATTERN = /^(?:0x[0-9a-f]+|\d+)$/i;
const OCTAL_OR_HEX_SEGMENT_PATTERN = /^(?:0[0-7]+|0x[0-9a-f]+)$/i;
const FORBIDDEN_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".localdomain"];

export type EgressErrorCode =
  | "invalid_url"
  | "insecure_protocol"
  | "credentials_forbidden"
  | "port_forbidden"
  | "literal_ip_blocked"
  | "forbidden_host"
  | "host_not_allowed"
  | "redirect_blocked"
  | "upstream_status"
  | "mime_not_allowed"
  | "response_too_large"
  | "timeout"
  | "aborted"
  | "network_error";

export class EgressError extends Error {
  readonly code: EgressErrorCode;
  readonly status: number | null;

  constructor(code: EgressErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "EgressError";
    this.code = code;
    this.status = status;
  }
}

export const STOCK_EGRESS_HOSTS: ReadonlySet<string> = createHostAllowlist([
  "api.pexels.com",
  "images.pexels.com",
  "videos.pexels.com",
  "pixabay.com",
  "api.pixabay.com",
  "cdn.pixabay.com",
]);

export function createHostAllowlist(entries: Iterable<string>): ReadonlySet<string> {
  const normalizedHosts = new Set<string>();
  for (const entry of entries) {
    const host = normalizeAllowlistEntry(entry);
    normalizedHosts.add(host);
  }
  return normalizedHosts;
}

function normalizeAllowlistEntry(entry: string): string {
  if (typeof entry !== "string")
    throw new EgressError("host_not_allowed", "Host allowlist entry is invalid.");
  const trimmed = entry.trim();
  if (
    trimmed.includes("*") ||
    trimmed.includes("/") ||
    trimmed.includes(":") ||
    trimmed.includes("@")
  ) {
    throw new EgressError("host_not_allowed", "Host allowlist entries must be exact hostnames.");
  }
  const normalized = trimmed.toLowerCase().replace(/\.+$/, "");
  if (!HOSTNAME_PATTERN.test(normalized) || isLiteralOrLocalHost(normalized)) {
    throw new EgressError("host_not_allowed", "Host allowlist entry is not a public DNS hostname.");
  }
  return normalized;
}

export function validateEgressUrl(rawUrl: string, allowedHosts: ReadonlySet<string>): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EgressError("invalid_url", "Egress URL is malformed.");
  }
  if (url.protocol !== "https:") {
    throw new EgressError("insecure_protocol", "Egress URL must use https://.");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new EgressError("credentials_forbidden", "Egress URL must not contain credentials.");
  }
  if (url.port.length > 0) {
    throw new EgressError("port_forbidden", "Egress URL must use the default HTTPS port.");
  }
  const normalizedHost = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (normalizedHost.length === 0 || normalizedHost.includes("%")) {
    throw new EgressError("invalid_url", "Egress URL hostname is invalid.");
  }
  if (isLiteralIp(normalizedHost)) {
    throw new EgressError("literal_ip_blocked", "Literal IP addresses are forbidden for egress.");
  }
  if (isLocalHostname(normalizedHost)) {
    throw new EgressError(
      "forbidden_host",
      "Local and internal hostnames are forbidden for egress.",
    );
  }
  if (!allowedHosts.has(normalizedHost)) {
    throw new EgressError("host_not_allowed", `Host "${normalizedHost}" is not allowlisted.`);
  }
  return url;
}

function isLiteralOrLocalHost(normalizedHost: string): boolean {
  return isLiteralIp(normalizedHost) || isLocalHostname(normalizedHost);
}

function isLiteralIp(normalizedHost: string): boolean {
  if (normalizedHost.startsWith("[") || normalizedHost.includes(":")) return true;
  if (IPV4_PATTERN.test(normalizedHost)) return true;
  if (NUMERIC_HOST_PATTERN.test(normalizedHost)) return true;
  const labels = normalizedHost.split(".");
  return labels.length > 0 && labels.every((label) => OCTAL_OR_HEX_SEGMENT_PATTERN.test(label));
}

function isLocalHostname(normalizedHost: string): boolean {
  if (normalizedHost === "localhost") return true;
  return FORBIDDEN_HOST_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix));
}
