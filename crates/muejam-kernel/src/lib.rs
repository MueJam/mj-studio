#![forbid(unsafe_code)]
#![cfg_attr(not(test), deny(clippy::panic))]

pub mod anchor;
pub mod hash;
pub mod history;
pub mod index;
pub mod model;
pub mod ripple;
pub mod spatial;
pub mod store;
pub mod time;
pub mod verifier;
pub mod wasm;

pub use anchor::{
    AnchorError, AnchorEval, AnchorReconciliationPlan, AnchorResolutionAction, AnchoredRipplePlan,
    OrphanReason, SourceTimeRange, apply_anchored_clip_delete, apply_anchored_clip_update,
    apply_anchored_ripple_edit, build_content_anchor, compile_anchored_clip_delete_op,
    compile_anchored_clip_update_op, compile_anchored_ripple_op, evaluate_anchor_start,
    parent_source_range, plan_anchor_reconciliation, plan_anchored_clip_delete,
    plan_anchored_clip_update, plan_anchored_ripple_edit, plan_reconcile_anchors,
    reconcile_anchors, source_pts_from_timeline_start,
};
pub use hash::{
    DocHash, HashError, MAX_CBOR_BYTES, MAX_CBOR_DEPTH, MAX_CBOR_ITEMS, SCHEMA_VERSION,
    WalEnvelope, canonical_snapshot_cbor, compute_cbor_blake3, compute_doc_hash,
};
pub use history::{
    CommittedEntry, CommittedTransaction, HistoryError, KernelOp, MAX_OPS_PER_TRANSACTION,
    MAX_UNDO_STEPS, TimelineHistory, Transaction, TransactionActor, TransactionId,
    TransactionProvenance, apply_ops, apply_transaction,
};
pub use index::{
    ActiveItemRef, FramePlanBuffer, FramePlanSliceResult, IndexSyncStats, TimelineIntervalIndex,
    resolve_item,
};
pub use model::{
    AssetSha256, AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload,
    CaptionPayload, Clip, ClipId, ColorSpaceId, ContentAnchor, FitMode, GainLinear, Gap,
    GeneratorPayload, ImagePayload, MAX_ANCHOR_DEPTH, MAX_CAPTION_TEXT_BYTES, MAX_CLIPS_PER_TRACK,
    MAX_GAIN_LINEAR, MAX_ID_LEN_BYTES, MAX_NAME_LEN_BYTES, MAX_SPEED_MULTIPLIER, MAX_TOTAL_CLIPS,
    MAX_TRACKS, MIN_SPEED_MULTIPLIER, MediaKind, MediaPayload, OrphanAnchorPolicy,
    SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError, TimelineConfig, Track,
    TrackId, TrackItem, TrackKind, VectorPayload, VideoPayload, VideoPayloadSpec,
    VisualGeneratorPayload,
};
pub use ripple::{
    RippleEdit, RippleError, RipplePlan, SplitRecord, apply_ripple_edit, compile_ripple_op,
    pack_magnetic_sequence, plan_ripple_edit,
};
pub use spatial::{
    AffineMat3, CanvasDimensions, CanvasRect, EvaluatedSpatialPlan, MasterDimensions,
    OrthogonalRotation, PixelAspectRatio, Point2D, SpatialError, bake_master_dimensions,
    compute_fit_scale, evaluate_clip_spatial, evaluate_clip_spatial_with_caption_box,
    evaluate_spatial_plan,
};
pub use store::TimelineSnapshot;
pub use time::{
    DurationFlicks, FLICKS_PER_MILLISECOND, FLICKS_PER_SECOND, Flicks, MAX_JS_INT53, MIN_JS_INT53,
    NonNegativeFlicks, RationalRate, TimeError, Timecode,
};
pub use verifier::{
    AudioLoudnessProbe, AvSyncProbe, CaptionBoxHint, DEFAULT_LUFS_TOLERANCE,
    DEFAULT_MAX_CLIP_GAIN_LINEAR, DEFAULT_MAX_PAUSE_FLICKS, DEFAULT_MAX_TRUE_PEAK_DBTP,
    DEFAULT_MIN_LUMA_VARIANCE, DEFAULT_MIN_PAUSE_FLICKS, DEFAULT_TARGET_LUFS, FrameLumaInput,
    MAX_LUMA_FRAMES, MAX_LUMA_SAMPLES_PER_FRAME, MAX_VERIFIER_VIOLATIONS, PauseGapBounds,
    SafeZoneNorm, Stage1Report, Stage1VerifyConfig, Stage1VerifyInput, VerifierCode,
    VerifierFinding, VerifierSeverity, verify_stage1, verify_stage1_with_index,
};
pub use wasm::{
    AudioInsertSpec, CaptionInsertSpec, KernelAbiError, KernelSession, Stage1FlatInput,
    VideoInsertSpec, decode_ops_cbor, decode_snapshot_cbor,
};
