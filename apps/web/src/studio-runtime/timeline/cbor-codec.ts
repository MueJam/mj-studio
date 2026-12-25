const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const MAX_DEPTH = 16;

export class CborError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "CborError";
  }
}

function appendBytes(target: number[], bytes: Uint8Array): void {
  for (const byte of bytes) target.push(byte);
}

function encodeHead(major: number, value: bigint): number[] {
  const prefix = major << 5;
  if (value < 24n) return [prefix | Number(value)];
  if (value < 0x100n) return [prefix | 24, Number(value)];
  if (value < 0x10000n) return [prefix | 25, Number(value >> 8n), Number(value & 0xffn)];
  if (value < 0x1_0000_0000n) {
    return [
      prefix | 26,
      Number((value >> 24n) & 0xffn),
      Number((value >> 16n) & 0xffn),
      Number((value >> 8n) & 0xffn),
      Number(value & 0xffn),
    ];
  }
  const out = [prefix | 27];
  for (let shift = 56n; shift >= 0n; shift -= 8n) out.push(Number((value >> shift) & 0xffn));
  return out;
}

function floatBytes(bits: Uint8Array): number[] {
  return Array.from(bits);
}

export function encodeTextKeyBytes(key: string): Uint8Array {
  const text = TEXT_ENCODER.encode(key);
  const writer = new CborWriter();
  writer.text(key);
  const encoded = writer.toBytes();
  if (encoded.byteLength !== text.byteLength + 1 && encoded.byteLength !== text.byteLength + 2) {
    return encoded;
  }
  return encoded;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  if (a.byteLength !== b.byteLength) return a.byteLength - b.byteLength;
  for (let index = 0; index < a.byteLength; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Canonical RFC 8949 CBOR writer matching Rust `hash/cbor.rs` minimal integer and float encoding. */
export class CborWriter {
  private readonly bytes: number[] = [];

  public toBytes(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }

  private append(parts: readonly number[]): void {
    for (const byte of parts) this.bytes.push(byte);
  }

  public unsigned(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new CborError(`Expected non-negative safe integer, got ${String(value)}.`);
    }
    this.append(encodeHead(0, BigInt(value)));
  }

  public signed(value: number): void {
    if (!Number.isSafeInteger(value)) {
      throw new CborError(`Expected safe integer, got ${String(value)}.`);
    }
    if (value >= 0) this.append(encodeHead(0, BigInt(value)));
    else this.append(encodeHead(1, BigInt(-1 - value)));
  }

  public f64(value: number): void {
    if (!Number.isFinite(value)) throw new CborError("Non-finite f64 is not canonical.");
    const canonical = Object.is(value, -0) ? 0 : value;
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, canonical, false);
    this.bytes.push(0xfb);
    this.append(floatBytes(new Uint8Array(buffer)));
  }

  public f32(value: number): void {
    if (!Number.isFinite(value)) throw new CborError("Non-finite f32 is not canonical.");
    const rounded = Math.fround(value);
    if (!Number.isFinite(rounded)) throw new CborError("f32 overflow.");
    const canonical = Object.is(rounded, -0) ? 0 : rounded;
    const buffer = new ArrayBuffer(4);
    new DataView(buffer).setFloat32(0, canonical, false);
    this.bytes.push(0xfa);
    this.append(floatBytes(new Uint8Array(buffer)));
  }

  public text(value: string): void {
    const encoded = TEXT_ENCODER.encode(value);
    this.append(encodeHead(3, BigInt(encoded.byteLength)));
    appendBytes(this.bytes, encoded);
  }

  public bool(value: boolean): void {
    this.bytes.push(value ? 0xf5 : 0xf4);
  }

  public null(): void {
    this.bytes.push(0xf6);
  }

  public arrayHeader(length: number): void {
    this.append(encodeHead(4, BigInt(length)));
  }

  public mapHeader(length: number): void {
    this.append(encodeHead(5, BigInt(length)));
  }

  public map(entries: readonly (readonly [string, () => void])[]): void {
    const encoded = entries.map(([key, writeValue]) => ({
      keyBytes: encodeTextKeyBytes(key),
      writeValue,
    }));
    encoded.sort((a, b) => compareBytes(a.keyBytes, b.keyBytes));
    this.mapHeader(encoded.length);
    for (const entry of encoded) {
      appendBytes(this.bytes, entry.keyBytes);
      entry.writeValue();
    }
  }
}

export class CborReader {
  private offset = 0;
  private readonly bytes: Uint8Array;

  public constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  public isEof(): boolean {
    return this.offset === this.bytes.byteLength;
  }

  public ensureEof(): void {
    if (!this.isEof()) throw new CborError("Trailing bytes in CBOR payload.");
  }

  private readByte(): number {
    if (this.offset >= this.bytes.byteLength) throw new CborError("Unexpected end of CBOR.");
    const byte = this.bytes[this.offset] ?? 0;
    this.offset += 1;
    return byte;
  }

  private readBytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 0) throw new CborError("Invalid byte length.");
    const end = this.offset + length;
    if (end > this.bytes.byteLength) throw new CborError("Unexpected end of CBOR.");
    const slice = this.bytes.subarray(this.offset, end);
    this.offset = end;
    return slice;
  }

  private readHead(): { readonly major: number; readonly arg: bigint } {
    const initial = this.readByte();
    const major = initial >> 5;
    const info = initial & 0x1f;
    if (info < 24) return { major, arg: BigInt(info) };
    if (info === 24) return { major, arg: BigInt(this.readByte()) };
    if (info === 25) {
      const a = BigInt(this.readByte());
      const b = BigInt(this.readByte());
      return { major, arg: (a << 8n) | b };
    }
    if (info === 26) {
      let value = 0n;
      for (let index = 0; index < 4; index += 1) value = (value << 8n) | BigInt(this.readByte());
      return { major, arg: value };
    }
    if (info === 27) {
      let value = 0n;
      for (let index = 0; index < 8; index += 1) value = (value << 8n) | BigInt(this.readByte());
      return { major, arg: value };
    }
    throw new CborError(`Unsupported CBOR additional info ${info}.`);
  }

  private toSafeNumber(value: bigint): number {
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborError("Integer exceeds int53.");
    return Number(value);
  }

  public readUnsigned(): number {
    const { major, arg } = this.readHead();
    if (major !== 0) throw new CborError(`Expected unsigned int, got major ${major}.`);
    return this.toSafeNumber(arg);
  }

  public readInteger(): number {
    const { major, arg } = this.readHead();
    if (major === 0) return this.toSafeNumber(arg);
    if (major === 1) {
      if (arg >= BigInt(Number.MAX_SAFE_INTEGER))
        throw new CborError("Negative int exceeds int53.");
      return -1 - Number(arg);
    }
    throw new CborError(`Expected integer, got major ${major}.`);
  }

  public readText(): string {
    const { major, arg } = this.readHead();
    if (major !== 3) throw new CborError(`Expected text, got major ${major}.`);
    const length = this.toSafeNumber(arg);
    try {
      return TEXT_DECODER.decode(this.readBytes(length));
    } catch {
      throw new CborError("Invalid UTF-8 in CBOR text.");
    }
  }

  public readBool(): boolean {
    const byte = this.readByte();
    if (byte === 0xf4) return false;
    if (byte === 0xf5) return true;
    throw new CborError("Expected CBOR boolean.");
  }

  public readNull(): null {
    if (this.readByte() !== 0xf6) throw new CborError("Expected CBOR null.");
    return null;
  }

  public peekNull(): boolean {
    return this.bytes[this.offset] === 0xf6;
  }

  public readF64(): number {
    if (this.readByte() !== 0xfb) throw new CborError("Expected CBOR f64.");
    const bytes = this.readBytes(8);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const value = view.getFloat64(0, false);
    if (!Number.isFinite(value)) throw new CborError("Non-finite f64 in CBOR.");
    if (Object.is(value, -0)) throw new CborError("Non-canonical -0.0 f64 in CBOR.");
    return value;
  }

  public readF32(): number {
    if (this.readByte() !== 0xfa) throw new CborError("Expected CBOR f32.");
    const bytes = this.readBytes(4);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const value = view.getFloat32(0, false);
    if (!Number.isFinite(value)) throw new CborError("Non-finite f32 in CBOR.");
    if (Object.is(value, -0)) throw new CborError("Non-canonical -0.0 f32 in CBOR.");
    return value;
  }

  public readArrayHeader(): number {
    const { major, arg } = this.readHead();
    if (major !== 4) throw new CborError(`Expected array, got major ${major}.`);
    return this.toSafeNumber(arg);
  }

  private readMapLength(): number {
    const { major, arg } = this.readHead();
    if (major !== 5) throw new CborError(`Expected map, got major ${major}.`);
    return this.toSafeNumber(arg);
  }

  public readMap(visitor: (key: string, depth: number) => void, depth = 0): void {
    if (depth > MAX_DEPTH) throw new CborError("CBOR map depth exceeded.");
    const length = this.readMapLength();
    let previousKey: Uint8Array | null = null;
    for (let index = 0; index < length; index += 1) {
      const start = this.offset;
      const key = this.readText();
      const keyBytes = this.bytes.subarray(start, this.offset);
      if (previousKey !== null && compareBytes(previousKey, keyBytes) >= 0) {
        throw new CborError("Non-canonical or duplicate CBOR map key order.");
      }
      previousKey = keyBytes;
      visitor(key, depth + 1);
    }
  }
}
