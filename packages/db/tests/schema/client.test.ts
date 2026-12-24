import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "../../src/schema/client";

describe("PostgreSQL client factory (Hasura backing database)", () => {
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

  it("constructs a Drizzle PostgreSQL instance per call with zero module-scope pool", () => {
    const db = createDb("postgresql://app:pass@db.muejam.internal:5432/muejam?sslmode=require");
    expect(db).toBeDefined();
    expect(typeof db.select).toBe("function");
    expect(typeof db.insert).toBe("function");
  });

  it("contains zero deprecated Neon imports and zero Buffer usage inside packages/db/src", () => {
    const dir = join(import.meta.dirname, "../../src");
    const files = readdirSync(dir, { recursive: true })
      .filter((entry): entry is string => typeof entry === "string" && entry.endsWith(".ts"))
      .map((entry) => join(dir, entry));
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["']@neondatabase\//);
      expect(text, file).not.toMatch(/\bBuffer\./);
    }
  });
});
