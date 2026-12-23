import type {
  IngestMediaMetadata,
  PeakMipmapWriteResult,
  ProxyTranscodeResult,
} from "@muejam/media-engine/ingest";

export interface MediaIngestRequest {
  readonly requestId: string;
  readonly file: File;
}

export interface MediaIngestSuccess {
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

export type MediaIngestResponse = MediaIngestSuccess | MediaIngestFailure;

export interface MediaIngestPayload {
  readonly metadata: IngestMediaMetadata;
  readonly proxy: ProxyTranscodeResult;
  readonly peaks: PeakMipmapWriteResult;
  readonly peaksBytes: Uint8Array | null;
  readonly proxyBytes: Uint8Array | null;
  readonly waveform: readonly number[];
}
