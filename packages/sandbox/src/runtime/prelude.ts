import { MAX_ERROR_MESSAGE_CHARS, MAX_ERROR_STACK_CHARS, MAX_OUTPUT_BYTES } from "./limits";

/**
 * Trusted prelude evaluated before SDK bootstrap/user code. It captures pristine intrinsics
 * (JSON parse/stringify, Promise brand, Object#toString, bound collection/string methods), removes
 * dynamic code constructors, binds read-only snapshot helpers, and returns host-held bounded
 * result/error formatters. No user-mutable prototype hooks are consulted during cloning,
 * serialization, or error formatting.
 */
const SANDBOX_PRELUDE_SOURCE = `(() => {
  "use strict";
  const parseJson = JSON.parse;
  const stringifyJson = JSON.stringify;
  const PromiseCtor = Promise;
  const ErrorCtor = Error;
  const SetCtor = Set;
  const StringCtor = String;
  const objectToString = Function.prototype.call.bind(Object.prototype.toString);
  const hasOwn = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
  const arrayPush = Function.prototype.call.bind(Array.prototype.push);
  const arrayJoin = Function.prototype.call.bind(Array.prototype.join);
  const setHas = Function.prototype.call.bind(Set.prototype.has);
  const setAdd = Function.prototype.call.bind(Set.prototype.add);
  const setDelete = Function.prototype.call.bind(Set.prototype.delete);
  const charCodeAt = Function.prototype.call.bind(String.prototype.charCodeAt);
  const sliceString = Function.prototype.call.bind(String.prototype.slice);
  const defineProperty = Object.defineProperty;
  const getPrototypeOf = Object.getPrototypeOf;
  const objectFreeze = Object.freeze;
  const arrayIsArray = Array.isArray;
  const objectKeys = Object.keys;
  const numberIsFinite = Number.isFinite;
  const root = parseJson(globalThis.__muejamSnapshotJson);
  delete globalThis.__muejamSnapshotJson;

  const lockConstructor = (proto) => {
    try {
      defineProperty(proto, "constructor", {
        value: undefined,
        configurable: false,
        writable: false,
      });
    } catch (_error) {}
  };
  const FunctionCtor = Function;
  lockConstructor(FunctionCtor.prototype);
  lockConstructor(getPrototypeOf(async function () {}));
  lockConstructor(getPrototypeOf(function* () {}));
  lockConstructor(getPrototypeOf(async function* () {}));
  delete globalThis.eval;
  delete globalThis.Function;

  const defineData = (target, key, value) => {
    defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  const cloneJsonValue = (value, depth) => {
    if (depth > 64) {
      throw new ErrorCtor("__muejam_json_result__");
    }
    if (value === null || typeof value !== "object") {
      return value;
    }
    if (arrayIsArray(value)) {
      const output = [];
      for (let i = 0; i < value.length; i += 1) {
        defineData(output, i, cloneJsonValue(value[i], depth + 1));
      }
      return output;
    }
    const output = {};
    const keys = objectKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      defineData(output, key, cloneJsonValue(value[key], depth + 1));
    }
    return output;
  };
  const cloneSnapshot = (value) => cloneJsonValue(value, 0);
  const requireStringFilter = (value, label) => {
    if (typeof value !== "string") {
      throw new ErrorCtor(label + " must be a string");
    }
    return value;
  };
  const byAsset = (all, mapped, filter) => {
    if (filter === undefined) {
      return cloneSnapshot(all);
    }
    const key = requireStringFilter(filter, "asset filter");
    return cloneSnapshot(hasOwn(mapped, key) ? mapped[key] : []);
  };

  globalThis.mode = root.mode;
  globalThis.console = objectFreeze({
    log: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  });
  globalThis.getSummary = () => cloneSnapshot(root.timeline.summary);
  globalThis.getSelection = () => cloneSnapshot(root.timeline.selection);
  globalThis.getPlayheadFrame = () => cloneSnapshot(root.timeline.playhead);
  globalThis.getTracks = () => cloneSnapshot(root.timeline.tracks);
  const filterClipsByTrack = (clips, trackIdFilter) => {
    const matched = [];
    for (let i = 0; i < clips.length; i += 1) {
      const clip = clips[i];
      if (clip.trackId === trackIdFilter) {
        matched[matched.length] = clip;
      }
    }
    return matched;
  };
  globalThis.getClips = (filter) => {
    if (filter === undefined) {
      return cloneSnapshot(root.timeline.clips);
    }
    const trackIdFilter = requireStringFilter(filter, "track filter");
    return cloneSnapshot(filterClipsByTrack(root.timeline.clips, trackIdFilter));
  };
  globalThis.getAssets = () => cloneSnapshot(root.timeline.assets);
  globalThis.getTranscriptWords = (filter) =>
    byAsset(root.semantic.words, root.semantic.wordsByAsset, filter);
  globalThis.getSilences = (filter) =>
    byAsset(root.semantic.silences, root.semantic.silencesByAsset, filter);

  const utf8ByteLength = (text) => {
    let bytes = 0;
    for (let i = 0; i < text.length; i += 1) {
      const code = charCodeAt(text, i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        const next = charCodeAt(text, i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i += 1;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    }
    return bytes;
  };

  const isThenable = (value) => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      return false;
    }
    try {
      if (value instanceof PromiseCtor) {
        return true;
      }
      if (objectToString(value) === "[object Promise]") {
        return true;
      }
      return typeof value.then === "function";
    } catch (_error) {
      return true;
    }
  };

  const appendChunk = (chunks, state, text) => {
    if (state.length + text.length > ${MAX_OUTPUT_BYTES}) {
      throw new ErrorCtor("__muejam_output_limit__");
    }
    arrayPush(chunks, text);
    state.length += text.length;
  };
  const quoteString = (value) => {
    if (value.length > ${MAX_OUTPUT_BYTES}) {
      throw new ErrorCtor("__muejam_output_limit__");
    }
    return stringifyJson(value);
  };
  const writeArrayValue = (value, depth, ancestors, chunks, state) => {
    appendChunk(chunks, state, "[");
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) {
        appendChunk(chunks, state, ",");
      }
      const item = value[i];
      if (item === undefined || typeof item === "function" || typeof item === "symbol") {
        appendChunk(chunks, state, "null");
      } else {
        writeJsonValue(item, depth + 1, ancestors, chunks, state);
      }
    }
    appendChunk(chunks, state, "]");
  };
  const writeObjectValue = (value, depth, ancestors, chunks, state) => {
    appendChunk(chunks, state, "{");
    const keys = objectKeys(value);
    let first = true;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const item = value[key];
      if (item === undefined || typeof item === "function" || typeof item === "symbol") {
        continue;
      }
      if (!first) {
        appendChunk(chunks, state, ",");
      }
      first = false;
      appendChunk(chunks, state, quoteString(key));
      appendChunk(chunks, state, ":");
      writeJsonValue(item, depth + 1, ancestors, chunks, state);
    }
    appendChunk(chunks, state, "}");
  };
  const writeJsonValue = (value, depth, ancestors, chunks, state) => {
    if (depth > 64) {
      throw new ErrorCtor("__muejam_json_result__");
    }
    if (value === null) {
      appendChunk(chunks, state, "null");
      return;
    }
    const kind = typeof value;
    if (kind === "string") {
      appendChunk(chunks, state, quoteString(value));
      return;
    }
    if (kind === "number") {
      appendChunk(chunks, state, numberIsFinite(value) ? StringCtor(value) : "null");
      return;
    }
    if (kind === "boolean") {
      appendChunk(chunks, state, value ? "true" : "false");
      return;
    }
    if (kind !== "object") {
      throw new ErrorCtor("__muejam_json_result__");
    }
    if (setHas(ancestors, value)) {
      throw new ErrorCtor("__muejam_json_result__");
    }
    setAdd(ancestors, value);
    try {
      if (arrayIsArray(value)) {
        writeArrayValue(value, depth, ancestors, chunks, state);
      } else {
        writeObjectValue(value, depth, ancestors, chunks, state);
      }
    } finally {
      setDelete(ancestors, value);
    }
  };
  const encodeResult = (value) => {
    if (isThenable(value)) {
      throw new ErrorCtor("__muejam_promise_result__");
    }
    if (
      value === undefined ||
      typeof value === "function" ||
      typeof value === "symbol" ||
      typeof value === "bigint"
    ) {
      throw new ErrorCtor("__muejam_json_result__");
    }
    const chunks = [];
    const state = { length: 0 };
    try {
      writeJsonValue(value, 0, new SetCtor(), chunks, state);
    } catch (error) {
      if (error instanceof ErrorCtor) {
        throw error;
      }
      throw new ErrorCtor("__muejam_json_result__");
    }
    const encoded = arrayJoin(chunks, "");
    if (encoded.length > ${MAX_OUTPUT_BYTES} || utf8ByteLength(encoded) > ${MAX_OUTPUT_BYTES}) {
      throw new ErrorCtor("__muejam_output_limit__");
    }
    return encoded;
  };

  const cut = (value, maxLength) => {
    let text;
    try {
      text = typeof value === "string" ? value : StringCtor(value);
    } catch (_error) {
      text = "";
    }
    return text.length > maxLength ? sliceString(text, 0, maxLength) : text;
  };

  const formatError = (err) => {
    let name = "Error";
    let message = "";
    let stack = "";
    try {
      if (err !== null && typeof err === "object") {
        name = cut(err.name === undefined ? "Error" : err.name, 64);
        message = cut(err.message === undefined ? "" : err.message, ${MAX_ERROR_MESSAGE_CHARS});
        stack = cut(err.stack === undefined ? "" : err.stack, ${MAX_ERROR_STACK_CHARS});
      } else {
        message = cut(err, ${MAX_ERROR_MESSAGE_CHARS});
      }
    } catch (_error) {
      message = "Uncaught exception";
    }
    const safeName = name || "Error";
    const safeMessage = message || "Uncaught exception";
    return (
      '{"name":' +
      quoteString(safeName) +
      ',"message":' +
      quoteString(safeMessage) +
      ',"stack":' +
      quoteString(stack) +
      "}"
    );
  };

  return { encodeResult, formatError };
})()`;

export function buildSandboxPreludeSource(): string {
  return SANDBOX_PRELUDE_SOURCE;
}
