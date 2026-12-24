export interface HasuraJwtSecretConfig {
  readonly type: "HS256";
  readonly key: string;
}

export interface WasabiProdConfig {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly bucket: string;
  readonly region: string;
  readonly endpoint: string;
}

export interface HasuraProdConfig {
  readonly hasuraGraphqlUrl: string;
  readonly hasuraQueryUrl: string;
  readonly hasuraAdminSecret: string;
  readonly jwtSecretKey: string;
  readonly appOrigin: string;
  readonly isProduction: boolean;
  readonly superAdminUserId: string | null;
  readonly wasabi: WasabiProdConfig | null;
  readonly centralPayUrl: string | null;
  readonly centralPaySecret: string | null;
  readonly mfaEncryptionKey: string | null;
  readonly youtubeTokenEncryptionKey: string | null;
}

function requireHttpsUrl(raw: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${name} must use HTTPS.`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(`${name} must not contain embedded credentials.`);
  }
  return parsed.href;
}

function parseHasuraJwtSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) throw new Error("HASURA_GRAPHQL_JWT_SECRET is required.");
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as { type?: unknown; key?: unknown };
    if (parsed.type !== "HS256" || typeof parsed.key !== "string" || parsed.key.length < 16) {
      throw new Error("HASURA_GRAPHQL_JWT_SECRET must be HS256 JSON with a >=16 char key.");
    }
    return parsed.key;
  }
  if (trimmed.length < 16) {
    throw new Error("HASURA_GRAPHQL_JWT_SECRET must be at least 16 characters.");
  }
  return trimmed;
}

function readWasabiConfig(env: Record<string, string | undefined>): WasabiProdConfig | null {
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim() || env.WASABI_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey =
    env.AWS_SECRET_ACCESS_KEY?.trim() || env.WASABI_SECRET_ACCESS_KEY?.trim() || "";
  const bucket = env.AWS_S3_BUCKET_NAME?.trim() || env.WASABI_BUCKET?.trim() || "";
  const region = env.AWS_REGION?.trim() || env.WASABI_REGION?.trim() || "eu-south-1";
  const endpoint =
    env.AWS_S3_ENDPOINT?.trim() ||
    env.WASABI_ENDPOINT?.trim() ||
    `https://s3.${region}.wasabisys.com`;
  if (accessKeyId.length === 0 || secretAccessKey.length === 0 || bucket.length === 0) {
    return null;
  }
  return { accessKeyId, secretAccessKey, bucket, region, endpoint };
}

function readAppOrigin(env: Record<string, string | undefined>): string {
  return (
    env.APP_ORIGIN?.trim() ||
    env.INTERNAL_APP_URL?.trim() ||
    "http://127.0.0.1:5173"
  ).replace(/\/+$/, "");
}

function readHasuraUrl(env: Record<string, string | undefined>): string {
  const raw = env.HASURA_GRAPHQL_URL?.trim() || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL?.trim() || "";
  return requireHttpsUrl(raw, "HASURA_GRAPHQL_URL");
}

function readAdminSecret(env: Record<string, string | undefined>): string {
  const secret = env.HASURA_ADMIN_SECRET?.trim() || env.HASURA_GRAPHQL_ADMIN_SECRET?.trim() || "";
  if (secret.length === 0) throw new Error("HASURA_ADMIN_SECRET is required.");
  return secret;
}

/**
 * Loads the shared Muejam Studio production configuration (Hasura + Wasabi + Central Pay).
 * Accepts exact legacy `.env.local` variable names without exposing any secret values.
 */
export function loadHasuraProdConfig(env: Record<string, string | undefined>): HasuraProdConfig {
  const hasuraGraphqlUrl = readHasuraUrl(env);
  const appOrigin = readAppOrigin(env);
  return {
    hasuraGraphqlUrl,
    hasuraQueryUrl: hasuraGraphqlUrl.replace(/\/v1\/graphql\/?$/, "/v2/query"),
    hasuraAdminSecret: readAdminSecret(env),
    jwtSecretKey: parseHasuraJwtSecret(env.HASURA_GRAPHQL_JWT_SECRET ?? ""),
    appOrigin,
    isProduction:
      env.NODE_ENV?.trim().toLowerCase() === "production" && appOrigin.startsWith("https://"),
    superAdminUserId: env.SUPER_ADMIN_USER_ID?.trim() || null,
    wasabi: readWasabiConfig(env),
    centralPayUrl: env.CENTRAL_PAY_URL?.trim() || null,
    centralPaySecret: env.CENTRAL_PAY_SECRET?.trim() || null,
    mfaEncryptionKey: env.MFA_ENCRYPTION_KEY?.trim() || null,
    youtubeTokenEncryptionKey: env.YOUTUBE_TOKEN_ENCRYPTION_KEY?.trim() || null,
  };
}
