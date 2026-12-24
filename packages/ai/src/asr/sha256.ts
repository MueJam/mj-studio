const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const INITIAL_H = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const BIT_LENGTH_DIVISOR = 0x2000_0000;

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Encode the FIPS 180-4 64-bit big-endian bit-length trailer without 32-bit shift overflow.
 * Safe well past the `512 MiB` (`0x2000_0000`) boundary up to `int53` byte counts.
 */
export function encodeBitLengthTrailer(totalBytes: number): Uint8Array {
  const trailer = new Uint8Array(8);
  const view = new DataView(trailer.buffer);
  const hi = Math.floor(totalBytes / BIT_LENGTH_DIVISOR) >>> 0;
  const lo = (totalBytes * 8) >>> 0;
  view.setUint32(0, hi, false);
  view.setUint32(4, lo, false);
  return trailer;
}

function expandSchedule(block: Uint8Array, offset: number, w: Uint32Array): void {
  const view = new DataView(block.buffer, block.byteOffset + offset, 64);
  for (let i = 0; i < 16; i += 1) {
    w[i] = view.getUint32(i * 4, false);
  }
  for (let i = 16; i < 64; i += 1) {
    const w15 = w[i - 15] ?? 0;
    const w2 = w[i - 2] ?? 0;
    const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
    const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
    w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
  }
}

function addWorkingState(state: Uint32Array, delta: readonly number[]): void {
  for (let i = 0; i < 8; i += 1) {
    state[i] = ((state[i] ?? 0) + (delta[i] ?? 0)) >>> 0;
  }
}

function compressBlock(
  state: Uint32Array,
  block: Uint8Array,
  offset: number,
  w: Uint32Array,
): void {
  expandSchedule(block, offset, w);
  let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = state;
  for (let i = 0; i < 64; i += 1) {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (s0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + temp1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) >>> 0;
  }
  addWorkingState(state, [a, b, c, d, e, f, g, h]);
}

function stateToHex(state: Uint32Array): string {
  let hex = "";
  for (let i = 0; i < 8; i += 1) {
    hex += (state[i] ?? 0).toString(16).padStart(8, "0");
  }
  return hex;
}

/** Zero-dependency incremental FIPS 180-4 SHA-256 hasher with `O(1)` memory footprint. */
export class StreamingSha256 {
  private readonly state = new Uint32Array(INITIAL_H);
  private readonly buffer = new Uint8Array(64);
  private readonly schedule = new Uint32Array(64);
  private bufferLen = 0;
  private totalBytes = 0;

  /** Reset internal state for reuse. */
  public reset(): void {
    this.state.set(INITIAL_H);
    this.buffer.fill(0);
    this.bufferLen = 0;
    this.totalBytes = 0;
  }

  /** Feed an arbitrary-length byte chunk in `O(1)` additional memory. */
  public update(chunk: Uint8Array): void {
    let offset = 0;
    this.totalBytes += chunk.byteLength;
    while (offset < chunk.byteLength) {
      const remaining = chunk.byteLength - offset;
      if (this.bufferLen === 0 && remaining >= 64) {
        compressBlock(this.state, chunk, offset, this.schedule);
        offset += 64;
      } else {
        const take = Math.min(64 - this.bufferLen, remaining);
        this.buffer.set(chunk.subarray(offset, offset + take), this.bufferLen);
        this.bufferLen += take;
        offset += take;
        if (this.bufferLen === 64) {
          compressBlock(this.state, this.buffer, 0, this.schedule);
          this.bufferLen = 0;
        }
      }
    }
  }

  /** Compute lowercase 64-char SHA-256 hex digest without mutating running state. */
  public digestHex(): string {
    const clonedState = new Uint32Array(this.state);
    const padLen = this.bufferLen < 56 ? 64 : 128;
    const padded = new Uint8Array(padLen);
    padded.set(this.buffer.subarray(0, this.bufferLen), 0);
    padded[this.bufferLen] = 0x80;
    padded.set(encodeBitLengthTrailer(this.totalBytes), padLen - 8);
    const localSchedule = new Uint32Array(64);
    for (let offset = 0; offset < padded.byteLength; offset += 64) {
      compressBlock(clonedState, padded, offset, localSchedule);
    }
    return stateToHex(clonedState);
  }
}
