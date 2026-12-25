import bcrypt from "bcryptjs";
import type { PasswordHasher } from "./auth-routes";

export const DEFAULT_BCRYPT_COST = 10;

/**
 * Pure-JS `bcryptjs` password hasher compatible with Cloudflare Workers, Bun, and Node.
 * Verifies legacy `$2a$` / `$2b$` production `auth.users.password_hash` rows at cost 10.
 */
export function createBcryptPasswordHasher(cost = DEFAULT_BCRYPT_COST): PasswordHasher {
  return {
    hash(password: string): Promise<string> {
      return bcrypt.hash(password, cost);
    },
    verify(password: string, hash: string): Promise<boolean> {
      if (password.length === 0 || hash.length === 0) return Promise.resolve(false);
      return bcrypt.compare(password, hash);
    },
  };
}
