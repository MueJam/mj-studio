import type {
  IngestMediaMetadata,
  PeakMipmapWriteResult,
  ProxyTranscodeResult,
} from "@muejam/media-engine/ingest";

export interface MediaIngestRequest {
  readonly kind?: "ingest";
  readonly requestId: string;
  readonly file: File;
}

export interface ExtractWavRequest {
  readonly kind: "extract_wav";
  readonly requestId: string;
  readonly file: File;
  readonly durationSec: number;
}

export type WorkerRequest = MediaIngestRequest | ExtractWavRequest;

export interface ExtractWavSuccess {
  readonly kind: "extract_wav";
  readonly requestId: string;
  readonly ok: true;
  readonly blob: Blob;
  readonly sampleRateHz: number;
  readonly totalFrames: number;
}

export interface MediaIngestSuccess {
  readonly kind?: "ingest";
  readonly requestId: string;
  readonly ok: true;
  readonly metadata: IngestMediaMetadata;
  readonly proxy: ProxyTranscodeResult;
  readonly peaks: PeakMipmapWriteResult;
  readonly peaksBytes: ArrayBuffer | null;
  readonly proxyBytes: ArrayBuffer | null;
  readonly waveform: readonly number[];
}

export interface MediaIngestFailure {
  readonly requestId: string;
  readonly ok: false;
  readonly message: string;
}

export type MediaIngestResponse = MediaIngestSuccess | ExtractWavSuccess | MediaIngestFailure;

export interface MediaIngestPayload {
  readonly metadata: IngestMediaMetadata;
  readonly proxy: ProxyTranscodeResult;
  readonly peaks: PeakMipmapWriteResult;
  readonly peaksBytes: Uint8Array | null;
  readonly proxyBytes: Uint8Array | null;
  readonly waveform: readonly number[];
}
