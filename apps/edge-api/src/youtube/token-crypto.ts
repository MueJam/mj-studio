import { type AesGcmVault, CryptoFormatError, createAesGcmVault } from "../auth/crypto";

export type YouTubeTokenPurpose = "refresh_token" | "access_token" | "upload_session";

export interface YouTubeTokenAadContext {
  readonly userId: string;
  readonly scopeId: string;
  readonly purpose: YouTubeTokenPurpose;
}

export interface YouTubeKeyringConfig {
  readonly activeKeyId: string;
  readonly keys: Readonly<Record<string, Uint8Array>>;
}

export interface YouTubeTokenVault {
  readonly activeKeyId: string;
  encrypt(plaintext: string, context: YouTubeTokenAadContext): Promise<string>;
  decrypt(envelope: string, context: YouTubeTokenAadContext): Promise<string>;
}

const KEY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;
const ENVELOPE_VERSION = "v1";

function assertValidKeyId(keyId: string): void {
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new CryptoFormatError("invalid_key", "YouTube encryption key id is invalid.");
  }
}

function buildTokenAad(keyId: string, context: YouTubeTokenAadContext): string {
  return `yt:${ENVELOPE_VERSION}:${keyId}:${context.userId.toLowerCase()}:${context.purpose}:${context.scopeId}`;
}

/**
 * Extracts the key id from a versioned 6-part YouTube token envelope
 * (`v1:<keyId>:v1:<iv>:<tag>:<ciphertext>`) without decrypting it.
 */
export function parseTokenEnvelopeKeyId(envelope: string): string | null {
  const parts = envelope.split(":");
  if (parts.length !== 6) return null;
  const [version, keyId, innerVersion] = parts;
  if (version !== ENVELOPE_VERSION || innerVersion !== ENVELOPE_VERSION) return null;
  if (keyId === undefined || !KEY_ID_PATTERN.test(keyId)) return null;
  return keyId;
}

/**
 * Versioned WebCrypto AES-256-GCM keyring vault for YouTube OAuth tokens
 * and resumable upload session URLs. Binds `keyId`, `userId`, `purpose`,
 * and `scopeId` as AAD so ciphertexts cannot be swapped across tenants.
 */
export async function createYouTubeTokenVault(
  config: YouTubeKeyringConfig,
): Promise<YouTubeTokenVault> {
  assertValidKeyId(config.activeKeyId);
  const vaults = new Map<string, AesGcmVault>();
  for (const [keyId, keyBytes] of Object.entries(config.keys)) {
    assertValidKeyId(keyId);
    vaults.set(keyId, await createAesGcmVault(keyBytes));
  }
  if (!vaults.has(config.activeKeyId)) {
    throw new CryptoFormatError(
      "invalid_key",
      "Active YouTube encryption key is missing from keyring.",
    );
  }

  return {
    activeKeyId: config.activeKeyId,
    async encrypt(plaintext: string, context: YouTubeTokenAadContext): Promise<string> {
      const vault = vaults.get(config.activeKeyId);
      if (vault === undefined) {
        throw new CryptoFormatError("invalid_key", "Active YouTube encryption key unavailable.");
      }
      const aad = buildTokenAad(config.activeKeyId, context);
      const innerEnvelope = await vault.encrypt(plaintext, aad);
      return `${ENVELOPE_VERSION}:${config.activeKeyId}:${innerEnvelope}`;
    },
    async decrypt(envelope: string, context: YouTubeTokenAadContext): Promise<string> {
      const parts = envelope.split(":");
      if (parts.length !== 6) {
        throw new CryptoFormatError("invalid_format", "Encrypted YouTube token format is invalid.");
      }
      const version = parts[0] ?? "";
      const keyId = parts[1] ?? "";
      const innerEnvelope = parts.slice(2).join(":");
      if (version !== ENVELOPE_VERSION) {
        throw new CryptoFormatError(
          "unsupported_version",
          "Encrypted YouTube token version is not supported.",
        );
      }
      const vault = vaults.get(keyId);
      if (vault === undefined) {
        throw new CryptoFormatError("invalid_key", "YouTube encryption key id is unknown.");
      }
      const aad = buildTokenAad(keyId, context);
      return vault.decrypt(innerEnvelope, aad);
    },
  };
}
