import { EgressError, validateEgressUrl } from "./url-policy";

export const DEFAULT_MAX_EGRESS_BYTES = 25 * 1024 * 1024;
export const DEFAULT_EGRESS_TIMEOUT_MS = 15_000;
export const DEFAULT_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "application/json",
]);

const MAX_BODY_READ_ITERATIONS = 8_192;
const MAX_TIMEOUT_MS = 120_000;
const FORBIDDEN_REQUEST_HEADERS = new Set([
  "host",
  "cookie",
  "connection",
  "content-length",
  "transfer-encoding",
  "upgrade",
]);
const FORBIDDEN_HEADER_PREFIX = "proxy-";

export type EgressFetchFn = (input: string, init: RequestInit) => Promise<Response>;

export interface EgressPolicy {
  readonly allowedMimeTypes?: ReadonlySet<string>;
  readonly maxResponseBytes?: number;
  readonly timeoutMs?: number;
}

export interface EgressRequestInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
  readonly signal?: AbortSignal;
}

export interface EgressResponse {
  readonly status: number;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface EgressClientOptions {
  readonly allowedHosts: ReadonlySet<string>;
  readonly fetchFn?: EgressFetchFn;
  readonly defaultPolicy?: EgressPolicy;
}

export interface EgressClient {
  fetch(url: string, init?: EgressRequestInit, policy?: EgressPolicy): Promise<EgressResponse>;
}

interface ResolvedEgressPolicy {
  readonly allowedMimeTypes: ReadonlySet<string>;
  readonly maxResponseBytes: number;
  readonly timeoutMs: number;
}

interface DeadlineSignal {
  readonly signal: AbortSignal;
  readonly didTimeout: () => boolean;
  readonly wasCallerAborted: () => boolean;
  readonly cleanup: () => void;
}

interface CancelState {
  canceled: boolean;
}

export function createEgressClient(options: EgressClientOptions): EgressClient {
  const fetchFn: EgressFetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const defaultPolicy = resolvePolicy(options.defaultPolicy);
  return {
    async fetch(url, init = {}, policy): Promise<EgressResponse> {
      const resolvedPolicy = resolvePolicy(policy, defaultPolicy);
      const urlObject = validateEgressUrl(url, options.allowedHosts);
      return executeEgressFetch({
        urlObject,
        init,
        policy: resolvedPolicy,
        fetchFn,
      });
    },
  };
}

function resolvePolicy(
  policy: EgressPolicy | undefined,
  base?: ResolvedEgressPolicy,
): ResolvedEgressPolicy {
  const allowedMimeTypes =
    policy?.allowedMimeTypes ?? base?.allowedMimeTypes ?? DEFAULT_ALLOWED_MIME_TYPES;
  const maxResponseBytes =
    policy?.maxResponseBytes ?? base?.maxResponseBytes ?? DEFAULT_MAX_EGRESS_BYTES;
  const timeoutMs = policy?.timeoutMs ?? base?.timeoutMs ?? DEFAULT_EGRESS_TIMEOUT_MS;
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes <= 0) {
    throw new EgressError("response_too_large", "Egress byte cap must be a positive integer.");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new EgressError("timeout", "Egress timeout is out of bounds.");
  }
  return { allowedMimeTypes, maxResponseBytes, timeoutMs: Math.trunc(timeoutMs) };
}

async function executeEgressFetch(params: {
  readonly urlObject: URL;
  readonly init: EgressRequestInit;
  readonly policy: ResolvedEgressPolicy;
  readonly fetchFn: EgressFetchFn;
}): Promise<EgressResponse> {
  const deadline = createDeadline(params.init.signal, params.policy.timeoutMs);
  const cancelState: CancelState = { canceled: false };
  let response: Response | null = null;
  try {
    response = await raceWithSignal(
      params.fetchFn(params.urlObject.href, buildFetchInit(params.init, deadline.signal)),
      deadline.signal,
    );
    assertSuccessResponse(response);
    const contentType = normalizeMimeType(response.headers.get("content-type"));
    if (contentType === null || !params.policy.allowedMimeTypes.has(contentType)) {
      await cancelResponseBody(response, cancelState);
      throw new EgressError("mime_not_allowed", "Upstream Content-Type is not allowlisted.");
    }
    assertContentLength(response, params.policy.maxResponseBytes);
    const bytes = await readBoundedBody(
      response,
      params.policy.maxResponseBytes,
      deadline.signal,
      cancelState,
    );
    return { status: response.status, contentType, bytes };
  } catch (error) {
    if (response !== null) await cancelResponseBody(response, cancelState);
    throw mapEgressFailure(error, deadline);
  } finally {
    deadline.cleanup();
  }
}

function buildFetchInit(init: EgressRequestInit, signal: AbortSignal): RequestInit {
  const headers = new Headers();
  for (const [name, value] of Object.entries(init.headers ?? {})) {
    const lowered = name.toLowerCase();
    if (FORBIDDEN_REQUEST_HEADERS.has(lowered) || lowered.startsWith(FORBIDDEN_HEADER_PREFIX))
      continue;
    headers.set(name, value);
  }
  const fetchInit: RequestInit = {
    method: init.method ?? "GET",
    headers,
    redirect: "manual",
    credentials: "omit",
    signal,
  };
  if (init.body !== undefined) fetchInit.body = init.body as BodyInit;
  return fetchInit;
}

function assertSuccessResponse(response: Response): void {
  if (response.status >= 300 && response.status < 400) {
    throw new EgressError(
      "redirect_blocked",
      "Upstream redirects are never followed.",
      response.status,
    );
  }
  if (!response.ok) {
    throw new EgressError(
      "upstream_status",
      "Upstream returned a non-success status.",
      response.status,
    );
  }
}

function assertContentLength(response: Response, maxBytes: number): void {
  const raw = response.headers.get("content-length");
  if (raw === null || !/^\d+$/.test(raw.trim())) return;
  if (Number(raw.trim()) > maxBytes) {
    throw new EgressError("response_too_large", "Upstream response exceeds the byte cap.");
  }
}

function normalizeMimeType(rawHeader: string | null): string | null {
  if (rawHeader === null) return null;
  const essence = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return essence.length > 0 ? essence : null;
}

async function cancelResponseBody(response: Response, cancelState: CancelState): Promise<void> {
  if (cancelState.canceled) return;
  cancelState.canceled = true;
  if (response.body === null) return;
  try {
    await response.body.cancel();
  } catch {
    // The stream may already be locked/canceled; rejection paths must never throw.
  }
}

async function readBoundedBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
  cancelState: CancelState,
): Promise<Uint8Array> {
  const body = response.body;
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  try {
    return await readChunks(reader, maxBytes, signal);
  } catch (error) {
    await cancelLockedReader(reader, cancelState);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function readChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (let iteration = 0; iteration < MAX_BODY_READ_ITERATIONS; iteration++) {
    const result = await raceWithSignal(reader.read(), signal);
    if (result.done) return concatChunks(chunks, totalBytes);
    totalBytes += result.value.byteLength;
    if (totalBytes > maxBytes) {
      throw new EgressError("response_too_large", "Upstream response exceeds the byte cap.");
    }
    chunks.push(result.value);
  }
  throw new EgressError("response_too_large", "Upstream response exceeded the read bound.");
}

async function cancelLockedReader(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  cancelState: CancelState,
): Promise<void> {
  if (cancelState.canceled) return;
  cancelState.canceled = true;
  try {
    await reader.cancel();
  } catch {
    // Ignore cancel failures after a rejected read.
  }
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function mapEgressFailure(error: unknown, deadline: DeadlineSignal): EgressError {
  if (error instanceof EgressError) return error;
  if (deadline.didTimeout()) return new EgressError("timeout", "Egress request timed out.");
  if (deadline.wasCallerAborted()) return new EgressError("aborted", "Egress request was aborted.");
  return new EgressError("network_error", "Egress request failed.");
}

function createDeadline(callerSignal: AbortSignal | undefined, timeoutMs: number): DeadlineSignal {
  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;
  const onCallerAbort = (): void => {
    callerAborted = true;
    controller.abort();
  };
  if (callerSignal?.aborted) {
    callerAborted = true;
    controller.abort();
  } else {
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    wasCallerAborted: () => callerAborted,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(new Error("aborted"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
