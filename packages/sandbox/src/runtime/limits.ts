/** CPU fuel budget per sandbox execution (`REQ-AGT-02`, `REQ-PERF-06`). */
export const CPU_FUEL_LIMIT_MS = 500;

/** Cold-start budget for a fresh QuickJS runtime/context + SDK bootstrap (`REQ-PERF-06`). */
export const COLD_START_BUDGET_MS = 25;

/** Idle QuickJS heap budget (`REQ-PERF-06`). */
export const IDLE_MEMORY_BUDGET_BYTES = 4 * 1024 * 1024;

/** Hard QuickJS heap cap (`REQ-AGT-02`, `REQ-PERF-06`). */
export const MEMORY_LIMIT_BYTES = 32 * 1024 * 1024;

/** QuickJS stack cap; 128 KiB stays below the WASM stack ceiling on Windows/Node. */
export const MAX_STACK_BYTES = 128 * 1024;

/** Maximum TypeScript source length accepted per execution. */
export const MAX_SOURCE_CHARS = 100_000;

/** Maximum serialized JSON output accepted from a sandbox execution. */
export const MAX_OUTPUT_BYTES = 64 * 1024;

/** Maximum serialized read-snapshot JSON injected into the sandbox. */
export const MAX_READ_SNAPSHOT_BYTES = 256 * 1024;

/** Maximum CBOR snapshot accepted by kernel slice sync. */
export const MAX_SNAPSHOT_CBOR_BYTES = 8 * 1024 * 1024;

/** Maximum CBOR WAL envelope accepted by kernel slice sync. */
export const MAX_WAL_BYTES = 1024 * 1024;

/** Maximum pending microtasks executed during trusted SDK bootstrap. */
export const MAX_PENDING_JOBS = 64;

/** Bound on error messages returned to the host / worker wire. */
export const MAX_ERROR_MESSAGE_CHARS = 512;

/** Bound on VM stack snippets inspected for line/column mapping. */
export const MAX_ERROR_STACK_CHARS = 2048;

/** Bound on request identifiers in worker protocol messages. */
export const MAX_REQUEST_ID_CHARS = 128;

/** Maximum number of read entities permitted in one snapshot. */
export const MAX_SNAPSHOT_ITEMS = 10_000;
