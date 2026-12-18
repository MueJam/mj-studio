export { assertCleanAudioSummary, createAudioHandleAuditor } from "./audio-auditor";
export { accumulatePlaneToStereo, createMediabunnyAudioBackend } from "./audio-backend";
export { ChunkAudioDecoder } from "./chunk-decoder";
export {
  clampChunkDurationSec,
  type MixWindowAtFrameParams,
  RollingChunkAudioMixer,
  type RollingChunkAudioMixerOptions,
} from "./rolling-chunk-mixer";
export {
  computeOnePoleAlpha,
  computeSoftKneeGainReductionDb,
  SoftKneeDucker,
} from "./soft-knee-ducking";
export {
  type ApplyDuckingParams,
  AUDIO_DECODE_MARGIN_SEC,
  AudioDecodeError,
  type AudioHandleAuditSummary,
  type AudioSampleHandle,
  type AudioStemClipSpec,
  type AudioStemRole,
  DEFAULT_ATTACK_MS,
  DEFAULT_CHUNK_DURATION_SEC,
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_RELEASE_MS,
  DEFAULT_SAMPLE_RATE_HZ,
  type DecodeAudioWindowParams,
  type DuckingParams,
  ENVELOPE_EPSILON,
  type IAudioDecoderBackend,
  type IAudioHandleAuditor,
  type IAudioSampleSinkPort,
  type IChunkAudioDecoderPort,
  type IDuckingProcessorPort,
  type IOpenAudioTrackSink,
  MAX_CHUNK_DURATION_SEC,
  MIN_CHUNK_DURATION_SEC,
  type StereoPcmChunk,
  SURROUND_DOWNMIX_GAIN,
} from "./types";
