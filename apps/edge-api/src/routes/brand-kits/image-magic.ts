import { normalizeMimeEssence } from "../media/schemas";

export const MAX_LOGO_BYTES = 256 * 1024;
export const MAX_LOGO_DIMENSION_PX = 4_096;
const MAX_PNG_CHUNKS = 4_096;
const MAX_WEBP_CHUNKS = 1_024;
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const IEEE_CRC32_TABLE = buildCrc32Table();

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
}

export function computeIeeeCrc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc = (IEEE_CRC32_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type LogoValidationResult =
  | {
      readonly ok: true;
      readonly mimeType: "image/png" | "image/webp";
      readonly ext: "png" | "webp";
      readonly widthPx: number;
      readonly heightPx: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | "empty_image"
        | "image_too_large"
        | "unsupported_media_type"
        | "svg_or_markup_rejected"
        | "invalid_image_structure"
        | "invalid_dimensions"
        | "mime_mismatch";
      readonly message: string;
    };

function looksLikeMarkupOrSvg(bytes: Uint8Array): boolean {
  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
  while (offset < bytes.length && offset < 64) {
    const b = bytes[offset] ?? 0;
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      offset++;
      continue;
    }
    return b === 0x3c; // '<' (blocks <svg, <?xml, <!DOCTYPE, <html, <script)
  }
  return false;
}

function readAscii4(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function isValidPngColorBitDepth(colorType: number, bitDepth: number): boolean {
  switch (colorType) {
    case 0:
      return (
        bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8 || bitDepth === 16
      );
    case 2:
    case 4:
    case 6:
      return bitDepth === 8 || bitDepth === 16;
    case 3:
      return bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8;
    default:
      return false;
  }
}

function invalidStructure(message: string): LogoValidationResult {
  return { ok: false, code: "invalid_image_structure", message };
}

function invalidDims(format: "PNG" | "WebP"): LogoValidationResult {
  return {
    ok: false,
    code: "invalid_dimensions",
    message: `${format} dimensions must be within 1..${MAX_LOGO_DIMENSION_PX}px.`,
  };
}

function dimsInBounds(w: number, h: number): boolean {
  return w >= 1 && h >= 1 && w <= MAX_LOGO_DIMENSION_PX && h <= MAX_LOGO_DIMENSION_PX;
}

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 33) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function parsePngIhdr(
  bytes: Uint8Array,
  view: DataView,
  dataStart: number,
  chunkLen: number,
  chunkType: string,
):
  | { readonly ok: true; readonly w: number; readonly h: number }
  | { readonly ok: false; readonly err: LogoValidationResult } {
  if (chunkType !== "IHDR" || chunkLen !== 13) {
    return { ok: false, err: invalidStructure("PNG must start with a 13-byte IHDR chunk.") };
  }
  const w = view.getUint32(dataStart, false);
  const h = view.getUint32(dataStart + 4, false);
  const validEncoding =
    isValidPngColorBitDepth(bytes[dataStart + 9] ?? 255, bytes[dataStart + 8] ?? 0) &&
    bytes[dataStart + 10] === 0 &&
    bytes[dataStart + 11] === 0 &&
    (bytes[dataStart + 12] === 0 || bytes[dataStart + 12] === 1);
  if (!validEncoding) return { ok: false, err: invalidStructure("Invalid PNG IHDR encoding.") };
  if (!dimsInBounds(w, h)) return { ok: false, err: invalidDims("PNG") };
  return { ok: true, w, h };
}

interface PngWalkState {
  offset: number;
  widthPx: number;
  heightPx: number;
  sawIhdr: boolean;
  sawIdat: boolean;
  sawIend: boolean;
}

function applyPngChunkType(
  bytes: Uint8Array,
  view: DataView,
  chunkIdx: number,
  dataStart: number,
  chunkLen: number,
  chunkType: string,
  state: PngWalkState,
): LogoValidationResult | null {
  if (chunkIdx === 0) {
    const ihdr = parsePngIhdr(bytes, view, dataStart, chunkLen, chunkType);
    if (!ihdr.ok) return ihdr.err;
    state.widthPx = ihdr.w;
    state.heightPx = ihdr.h;
    state.sawIhdr = true;
    return null;
  }
  if (chunkType === "IHDR") return invalidStructure("Duplicate PNG IHDR chunk.");
  if (chunkType === "IDAT") state.sawIdat = true;
  if (chunkType === "IEND") {
    if (chunkLen !== 0) return invalidStructure("PNG IEND chunk must have zero length.");
    state.sawIend = true;
  }
  return null;
}

function processPngChunk(
  bytes: Uint8Array,
  view: DataView,
  chunkIdx: number,
  state: PngWalkState,
): LogoValidationResult | null {
  if (bytes.length - state.offset < 12) return invalidStructure("Truncated PNG chunk header.");
  const chunkLen = view.getUint32(state.offset, false);
  if (chunkLen > bytes.length - state.offset - 12) {
    return invalidStructure("PNG chunk length exceeds file bounds.");
  }
  const chunkType = readAscii4(bytes, state.offset + 4);
  const dataStart = state.offset + 8;
  const crcOffset = dataStart + chunkLen;
  if (computeIeeeCrc32(bytes, state.offset + 4, crcOffset) !== view.getUint32(crcOffset, false)) {
    return invalidStructure(`Invalid CRC-32 in PNG ${chunkType}.`);
  }
  state.offset = crcOffset + 4;
  return applyPngChunkType(bytes, view, chunkIdx, dataStart, chunkLen, chunkType, state);
}

function validatePng(bytes: Uint8Array): LogoValidationResult {
  if (!hasPngSignature(bytes)) return invalidStructure("Invalid or truncated PNG signature.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const state: PngWalkState = {
    offset: 8,
    widthPx: 0,
    heightPx: 0,
    sawIhdr: false,
    sawIdat: false,
    sawIend: false,
  };
  for (let i = 0; i < MAX_PNG_CHUNKS && state.offset < bytes.length && !state.sawIend; i++) {
    const err = processPngChunk(bytes, view, i, state);
    if (err !== null) return err;
  }
  if (!state.sawIhdr || !state.sawIdat || !state.sawIend) {
    return invalidStructure("PNG is missing required IHDR, IDAT, or IEND chunks.");
  }
  if (state.offset !== bytes.length) {
    return invalidStructure("PNG contains trailing bytes after IEND.");
  }
  return {
    ok: true,
    mimeType: "image/png",
    ext: "png",
    widthPx: state.widthPx,
    heightPx: state.heightPx,
  };
}

function parseVp8Dimensions(
  bytes: Uint8Array,
  start: number,
  len: number,
): [number, number] | null {
  if (len < 10) return null;
  if (((bytes[start] ?? 1) & 1) !== 0) return null; // Must be keyframe.
  if (bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff];
}

function parseVp8lDimensions(
  bytes: Uint8Array,
  start: number,
  len: number,
): [number, number] | null {
  if (len < 5 || bytes[start] !== 0x2f) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const bits = view.getUint32(start + 1, true);
  return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
}

function parseVp8xDimensions(
  bytes: Uint8Array,
  start: number,
  len: number,
): [number, number] | null {
  if (len !== 10) return null;
  const wMinus1 =
    (bytes[start + 4] ?? 0) | ((bytes[start + 5] ?? 0) << 8) | ((bytes[start + 6] ?? 0) << 16);
  const hMinus1 =
    (bytes[start + 7] ?? 0) | ((bytes[start + 8] ?? 0) << 8) | ((bytes[start + 9] ?? 0) << 16);
  return [wMinus1 + 1, hMinus1 + 1];
}

function parseWebpPrimaryDims(
  bytes: Uint8Array,
  chunkType: string,
  dataStart: number,
  chunkLen: number,
): [number, number] | null {
  if (chunkType === "VP8 ") return parseVp8Dimensions(bytes, dataStart, chunkLen);
  if (chunkType === "VP8L") return parseVp8lDimensions(bytes, dataStart, chunkLen);
  if (chunkType === "VP8X") return parseVp8xDimensions(bytes, dataStart, chunkLen);
  return null;
}

interface WebpWalkState {
  offset: number;
  widthPx: number;
  heightPx: number;
  sawImageHeader: boolean;
}

function processWebpChunk(
  bytes: Uint8Array,
  view: DataView,
  chunkIdx: number,
  state: WebpWalkState,
): LogoValidationResult | null {
  if (bytes.length - state.offset < 8) return invalidStructure("Truncated WebP chunk header.");
  const chunkType = readAscii4(bytes, state.offset);
  const chunkLen = view.getUint32(state.offset + 4, true);
  const pad = chunkLen & 1;
  if (chunkLen + pad > bytes.length - state.offset - 8) {
    return invalidStructure("WebP chunk length exceeds file bounds.");
  }
  if (pad === 1 && bytes[state.offset + 8 + chunkLen] !== 0x00) {
    return invalidStructure("WebP chunk pad byte must be zero.");
  }
  if (chunkIdx === 0) {
    const dims = parseWebpPrimaryDims(bytes, chunkType, state.offset + 8, chunkLen);
    if (dims === null) return invalidStructure(`Invalid WebP ${chunkType} bitstream header.`);
    if (!dimsInBounds(dims[0], dims[1])) return invalidDims("WebP");
    [state.widthPx, state.heightPx] = dims;
    state.sawImageHeader = true;
  }
  state.offset += 8 + chunkLen + pad;
  return null;
}

function hasValidWebpHeader(bytes: Uint8Array, view: DataView): boolean {
  if (bytes.length < 20) return false;
  if (readAscii4(bytes, 0) !== "RIFF" || readAscii4(bytes, 8) !== "WEBP") return false;
  const riffSize = view.getUint32(4, true);
  return riffSize >= 4 && riffSize === bytes.length - 8;
}

function validateWebp(bytes: Uint8Array): LogoValidationResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!hasValidWebpHeader(bytes, view)) {
    return invalidStructure("Invalid WebP RIFF/WEBP header or length mismatch.");
  }
  const state: WebpWalkState = { offset: 12, widthPx: 0, heightPx: 0, sawImageHeader: false };
  for (let i = 0; i < MAX_WEBP_CHUNKS && state.offset < bytes.length; i++) {
    const err = processWebpChunk(bytes, view, i, state);
    if (err !== null) return err;
  }
  if (!state.sawImageHeader || state.offset !== bytes.length) {
    return invalidStructure("WebP chunk layout is incomplete or contains trailing bytes.");
  }
  return {
    ok: true,
    mimeType: "image/webp",
    ext: "webp",
    widthPx: state.widthPx,
    heightPx: state.heightPx,
  };
}

/** Validates Brand Kit logo bytes strictly as clean PNG or WebP before R2 storage (`REQ-DATA-03`). */
export function validateLogoImageBytes(
  bytes: Uint8Array,
  declaredContentType: string | undefined,
  maxBytes: number = MAX_LOGO_BYTES,
): LogoValidationResult {
  const mime = normalizeMimeEssence(declaredContentType);
  if (bytes.byteLength === 0) {
    return { ok: false, code: "empty_image", message: "Logo file is empty." };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      code: "image_too_large",
      message: `Logo exceeds the ${maxBytes} byte limit.`,
    };
  }
  if (mime !== "image/png" && mime !== "image/webp") {
    return {
      ok: false,
      code: "unsupported_media_type",
      message: "Brand Kit logos must be image/png or image/webp.",
    };
  }
  if (looksLikeMarkupOrSvg(bytes)) {
    return {
      ok: false,
      code: "svg_or_markup_rejected",
      message: "SVG and markup payloads are strictly rejected.",
    };
  }
  const detected = mime === "image/png" ? validatePng(bytes) : validateWebp(bytes);
  if (!detected.ok) return detected;
  if (detected.mimeType !== mime) {
    return {
      ok: false,
      code: "mime_mismatch",
      message: "Declared Content-Type does not match image magic bytes.",
    };
  }
  return detected;
}
