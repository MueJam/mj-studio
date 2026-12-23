mod metrics;
mod rules;
mod spatial_rules;

use crate::index::TimelineIntervalIndex;
use crate::model::{ClipId, TrackId};
use crate::spatial::MasterDimensions;
use crate::store::TimelineSnapshot;
use crate::time::{DurationFlicks, NonNegativeFlicks};

use self::metrics::{check_audio_loudness, check_luma_frames, validate_config};
use self::rules::{check_av_sync_probes, check_structure_media_gain_and_anchors};
use self::spatial_rules::{check_pause_gaps, check_spatial_and_safe_zones, check_visual_coverage};

/// Hard Power-of-10 cap on findings emitted by a single Stage 1 verification pass.
pub const MAX_VERIFIER_VIOLATIONS: usize = 256;

/// Hard cap on sampled luma frames accepted per verification call.
pub const MAX_LUMA_FRAMES: usize = 256;

/// Hard cap on luma pixels scanned per sampled frame.
pub const MAX_LUMA_SAMPLES_PER_FRAME: usize = 65_536;

/// Default minimum normalized `[0, 1]` luma variance (`sigma_Y^2 > epsilon`, `SRS §3.4`).
pub const DEFAULT_MIN_LUMA_VARIANCE: f64 = 1e-4;

/// Default hard true-peak ceiling (`-1.0 dBTP`, `SRS §3.3 Eq. 5`, `ADR-0007`).
pub const DEFAULT_MAX_TRUE_PEAK_DBTP: f64 = -1.0;

/// Default BS.1770-4 integrated loudness target (`-14.0 LUFS`).
pub const DEFAULT_TARGET_LUFS: f64 = -14.0;

/// Default BS.1770-4 integrated loudness tolerance (`±0.5 LUFS`).
pub const DEFAULT_LUFS_TOLERANCE: f64 = 0.5;

/// Default per-clip unmuted linear gain headroom (`2.0x` ~ `+6.02 dB`).
pub const DEFAULT_MAX_CLIP_GAIN_LINEAR: f64 = 2.0;

/// Default minimum narration pause gap (`0.15 s` in Flicks, `SRS §3.4`).
pub const DEFAULT_MIN_PAUSE_FLICKS: i64 = 105_840_000;

/// Default maximum narration pause gap (`0.35 s` in Flicks, `SRS §3.4`).
pub const DEFAULT_MAX_PAUSE_FLICKS: i64 = 246_960_000;

/// Normalized `[0, 1]` caption safe-zone rectangle (`+x` right, `+y` down).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct SafeZoneNorm {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl Default for SafeZoneNorm {
    fn default() -> Self {
        Self {
            left: 0.05,
            top: 0.05,
            right: 0.95,
            bottom: 0.90,
        }
    }
}

/// Optional bounded narration pause-gap range (`SRS §3.4`, `0.15–0.35 s` when requested).
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct PauseGapBounds {
    pub min_pause_flicks: DurationFlicks,
    pub max_pause_flicks: DurationFlicks,
}

/// Configuration for Stage 1 deterministic Rust hard verification (`REQ-AGT-04`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct Stage1VerifyConfig {
    pub safe_zone: SafeZoneNorm,
    pub max_av_sync_drift_flicks: i64,
    pub min_luma_variance: f64,
    pub max_true_peak_dbtp: f64,
    pub target_lufs: Option<(f64, f64)>,
    pub max_clip_gain_linear: f64,
    pub pause_gap_bounds: Option<PauseGapBounds>,
    pub check_visual_coverage: bool,
}

impl Default for Stage1VerifyConfig {
    fn default() -> Self {
        Self {
            safe_zone: SafeZoneNorm::default(),
            max_av_sync_drift_flicks: 0,
            min_luma_variance: DEFAULT_MIN_LUMA_VARIANCE,
            max_true_peak_dbtp: DEFAULT_MAX_TRUE_PEAK_DBTP,
            target_lufs: Some((DEFAULT_TARGET_LUFS, DEFAULT_LUFS_TOLERANCE)),
            max_clip_gain_linear: DEFAULT_MAX_CLIP_GAIN_LINEAR,
            pause_gap_bounds: None,
            check_visual_coverage: true,
        }
    }
}

/// Measured caption box override supplied by lazy `crates/muejam-text` (`T-009` seam).
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CaptionBoxHint {
    pub clip_id: ClipId,
    pub box_dims: MasterDimensions,
}

/// Explicit paired A/V clip alignment probe (`expected_offset = audio.start - video.start`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AvSyncProbe {
    pub video_clip_id: ClipId,
    pub audio_clip_id: ClipId,
    pub expected_offset_flicks: i64,
}

/// Sampled frame luma input for non-blank variance checking (`sigma_Y^2 > epsilon`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum FrameLumaInput<'a> {
    SamplesF32 {
        timestamp_flicks: NonNegativeFlicks,
        luma_y: &'a [f32],
    },
    SamplesU8 {
        timestamp_flicks: NonNegativeFlicks,
        luma_y: &'a [u8],
    },
    Summary {
        timestamp_flicks: NonNegativeFlicks,
        mean_y: f64,
        variance_y: f64,
    },
}

/// Measured export/preview audio loudness & true-peak probe (`SRS §3.3 Eq. 5`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct AudioLoudnessProbe {
    pub integrated_lufs: Option<f64>,
    pub true_peak_dbtp: f64,
    pub is_all_silence: bool,
}

/// External measurement probes passed alongside a `TimelineSnapshot` into Stage 1 verification.
#[derive(Clone, Debug, Default)]
pub struct Stage1VerifyInput<'a> {
    pub caption_boxes: &'a [CaptionBoxHint],
    pub av_sync_probes: &'a [AvSyncProbe],
    pub luma_frames: &'a [FrameLumaInput<'a>],
    pub loudness: Option<AudioLoudnessProbe>,
    pub dramatic_beat_clip_ids: &'a [ClipId],
}

/// Severity classification for Stage 1 verification findings.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
#[repr(u8)]
pub enum VerifierSeverity {
    Warning = 0,
    HardFail = 1,
}

impl VerifierSeverity {
    #[must_use]
    pub const fn as_u8(self) -> u8 {
        self as u8
    }
}

/// Stable numeric diagnostic code for Stage 1 verification findings (`WASM` wire-safe).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
#[repr(u16)]
pub enum VerifierCode {
    MagneticTrackNotContiguous = 1,
    AnchorNotAllowedOnMain = 2,
    InvalidMediaTrackBinding = 3,
    GapOnNonMainTrack = 4,
    TimelineBoundsExceeded = 5,
    AvSyncDrift = 6,
    OrphanedAnchor = 7,
    AnchorCycleOrDepthExceeded = 8,
    CaptionSafeZoneViolation = 9,
    BlankFrameLuma = 10,
    BlankVisualCoverage = 11,
    TruePeakCeilingExceeded = 12,
    LoudnessOutOfBounds = 13,
    ExcessiveClipGain = 14,
    NonFiniteMetricInput = 15,
    PauseGapOutOfBounds = 16,
    OffCanvasVisualWarning = 17,
}

impl VerifierCode {
    #[must_use]
    pub const fn as_u16(self) -> u16 {
        self as u16
    }
}

/// Single deterministic diagnostic emitted by Stage 1 verification.
#[derive(Clone, Debug, PartialEq)]
pub struct VerifierFinding {
    pub code: VerifierCode,
    pub severity: VerifierSeverity,
    pub track_index: Option<u32>,
    pub item_index: Option<u32>,
    pub track_id: Option<TrackId>,
    pub clip_id: Option<ClipId>,
    pub timestamp_flicks: Option<NonNegativeFlicks>,
    pub measured: f64,
    pub limit: f64,
}

/// Result of Stage 1 deterministic Rust hard verification (`REQ-AGT-04`).
#[derive(Clone, Debug, PartialEq)]
pub struct Stage1Report {
    passed: bool,
    truncated: bool,
    findings: Vec<VerifierFinding>,
}

impl Stage1Report {
    #[must_use]
    pub const fn passed(&self) -> bool {
        self.passed
    }

    #[must_use]
    pub const fn truncated(&self) -> bool {
        self.truncated
    }

    #[must_use]
    pub fn findings(&self) -> &[VerifierFinding] {
        &self.findings
    }
}

pub(crate) struct FindingSink {
    findings: Vec<VerifierFinding>,
    hard_failed: bool,
    truncated: bool,
}

impl FindingSink {
    fn new() -> Self {
        Self {
            findings: Vec::new(),
            hard_failed: false,
            truncated: false,
        }
    }

    pub(crate) fn push(&mut self, finding: VerifierFinding) {
        let is_hard = finding.severity == VerifierSeverity::HardFail;
        if is_hard {
            self.hard_failed = true;
        }
        if self.findings.len() >= MAX_VERIFIER_VIOLATIONS {
            self.truncated = true;
            if is_hard
                && let Some(slot) = self
                    .findings
                    .iter_mut()
                    .rev()
                    .find(|f| f.severity == VerifierSeverity::Warning)
            {
                *slot = finding;
            }
            return;
        }
        self.findings.push(finding);
    }

    pub(crate) fn is_full(&self) -> bool {
        self.truncated && self.hard_failed
    }

    fn finish(self) -> Stage1Report {
        Stage1Report {
            passed: !self.hard_failed,
            truncated: self.truncated,
            findings: self.findings,
        }
    }
}

/// Runs Stage 1 deterministic hard verification using a caller-owned `TimelineIntervalIndex`.
#[must_use]
pub fn verify_stage1_with_index(
    snapshot: &TimelineSnapshot,
    index: &mut TimelineIntervalIndex,
    config: &Stage1VerifyConfig,
    input: &Stage1VerifyInput<'_>,
) -> Stage1Report {
    let mut sink = FindingSink::new();
    if !validate_config(config, &mut sink) {
        return sink.finish();
    }
    let clip_map = check_structure_media_gain_and_anchors(snapshot, config, &mut sink);
    check_av_sync_probes(&clip_map, config, input.av_sync_probes, &mut sink);
    check_spatial_and_safe_zones(snapshot, config, input.caption_boxes, &mut sink);
    if config.check_visual_coverage && !sink.is_full() {
        let _ = index.sync(snapshot);
        check_visual_coverage(snapshot, index, &mut sink);
    }
    if let Some(bounds) = config.pause_gap_bounds {
        check_pause_gaps(snapshot, bounds, input.dramatic_beat_clip_ids, &mut sink);
    }
    check_luma_frames(config, input.luma_frames, &mut sink);
    if let Some(loudness) = input.loudness {
        check_audio_loudness(config, loudness, &mut sink);
    }
    sink.finish()
}

/// Runs Stage 1 deterministic hard verification with a fresh temporary `TimelineIntervalIndex`.
#[must_use]
pub fn verify_stage1(
    snapshot: &TimelineSnapshot,
    config: &Stage1VerifyConfig,
    input: &Stage1VerifyInput<'_>,
) -> Stage1Report {
    let mut index = TimelineIntervalIndex::new();
    verify_stage1_with_index(snapshot, &mut index, config, input)
}
