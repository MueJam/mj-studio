import { describe, expect, it } from "vitest";
import {
  decodeByteaHex,
  encodeByteaHex,
  formatInt53ToBigintString,
  parseBigintToInt53,
} from "../../src/schema/types";

describe("safeBigintInt53 and bytea codecs", () => {
  it("parses exact BIGINT decimal strings, bigints, and safe numbers into int53", () => {
    expect(parseBigintToInt53("0")).toBe(0);
    expect(parseBigintToInt53("-0")).toBe(0);
    expect(parseBigintToInt53(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseBigintToInt53(String(Number.MIN_SAFE_INTEGER))).toBe(Number.MIN_SAFE_INTEGER);
    expect(parseBigintToInt53(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseBigintToInt53(42)).toBe(42);
    expect(Object.is(parseBigintToInt53(-0), 0)).toBe(true);
  });

  it("rejects out-of-range int53 values, floats, NaN, Infinity, and malformed strings", () => {
    const over = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
    const under = BigInt(Number.MIN_SAFE_INTEGER) - 1n;
    const badInputs: readonly (string | bigint | number)[] = [
      over.toString(),
      under.toString(),
      over,
      under,
      Number.MAX_SAFE_INTEGER + 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1.5,
      "",
      "   ",
      "12a",
      "1.0",
      "1e5",
    ];
    for (const bad of badInputs) {
      expect(() => parseBigintToInt53(bad), String(bad)).toThrow(RangeError);
    }
  });

  it("formats safe int53 numbers to decimal strings and rejects unsafe values", () => {
    expect(formatInt53ToBigintString(0)).toBe("0");
    expect(formatInt53ToBigintString(-0)).toBe("0");
    expect(formatInt53ToBigintString(Number.MAX_SAFE_INTEGER)).toBe("9007199254740991");
    expect(formatInt53ToBigintString(Number.MIN_SAFE_INTEGER)).toBe("-9007199254740991");
    expect(() => formatInt53ToBigintString(1.2)).toThrow(RangeError);
    expect(() => formatInt53ToBigintString(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });

  it("round-trips Uint8Array bytea values through Postgres hex format without Buffer", () => {
    const hash = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) hash[i] = (i * 7 + 3) & 0xff;
    const hex = encodeByteaHex(hash);
    expect(hex.startsWith("\\x")).toBe(true);
    expect(hex.length).toBe(66);
    expect(decodeByteaHex(hex)).toEqual(hash);
    expect(decodeByteaHex(hash)).toEqual(hash);
    expect(decodeByteaHex("\\x")).toEqual(new Uint8Array(0));

    expect(() => decodeByteaHex("deadbeef")).toThrow(TypeError);
    expect(() => decodeByteaHex("\\xabc")).toThrow(TypeError);
    expect(() => decodeByteaHex("\\xzz")).toThrow(TypeError);
  });
});
