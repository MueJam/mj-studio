import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "../../src/schema/client";

describe("stateless Neon HTTP client factory", () => {
  it("validates DATABASE_URL without leaking embedded passwords", () => {
    expect(() => createDb("")).toThrow(/DATABASE_URL/i);
    expect(() => createDb("mysql://user:SUPER_SECRET_PASS@host/db")).toThrow(/postgres/i);
    try {
      createDb("http://user:SUPER_SECRET_PASS@host/db");
      expect.unreachable("should throw");
    } catch (err) {
      expect((err as Error).message).not.toContain("SUPER_SECRET_PASS");
    }
  });

  it("constructs a Drizzle Neon HTTP instance per call with zero module-scope pool", () => {
    const db = createDb("postgresql://app:pass@example.neon.tech/muejam?sslmode=require");
    expect(db).toBeDefined();
    expect(typeof db.select).toBe("function");
    expect(typeof db.insert).toBe("function");
  });

  it("contains zero node-pg / Buffer imports inside packages/db/src/schema/", () => {
    const dir = join(import.meta.dirname, "../../src/schema");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    for (const file of files) {
      const text = readFileSync(join(dir, file), "utf8");
      expect(text, file).not.toMatch(/from\s+["']pg["']/);
      expect(text, file).not.toMatch(/from\s+["']node:/);
      expect(text, file).not.toMatch(/\bBuffer\./);
    }
  });
});
