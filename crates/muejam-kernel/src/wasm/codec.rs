use std::fmt;
use std::num::NonZeroU32;

use crate::anchor::AnchorError;
use crate::hash::HashError;
use crate::history::HistoryError;
use crate::model::{
    AudioStemRole, ColorSpaceId, FitMode, OrphanAnchorPolicy, StoreError, TrackKind,
};
use crate::ripple::RippleError;
use crate::spatial::{MasterDimensions, SpatialError};
use crate::store::TimelineSnapshot;
use crate::time::{DurationFlicks, Flicks, MAX_JS_INT53, NonNegativeFlicks, TimeError};
use crate::verifier::{
    AudioLoudnessProbe, CaptionBoxHint, FrameLumaInput, MAX_LUMA_FRAMES, PauseGapBounds,
    SafeZoneNorm, Stage1Report, Stage1VerifyConfig,
};

/// Pure-Rust typed ABI error returned by `KernelSession` (converted to `JsValue` only at `wasm.rs`).
#[derive(Clone, Debug, PartialEq)]
pub enum KernelAbiError {
    InvalidArgument { detail: String },
    WalMismatch { detail: String },
    Time(TimeError),
    Store(StoreError),
    Hash(HashError),
    History(HistoryError),
    Ripple(RippleError),
    Anchor(AnchorError),
    Spatial(SpatialError),
}

impl KernelAbiError {
    pub(crate) fn invalid(msg: impl Into<String>) -> Self {
        Self::InvalidArgument { detail: msg.into() }
    }

    pub(crate) fn wal_mismatch(msg: impl Into<String>) -> Self {
        Self::WalMismatch { detail: msg.into() }
    }
}

impl fmt::Display for KernelAbiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidArgument { detail } => write!(f, "invalid ABI argument: {detail}"),
            Self::WalMismatch { detail } => write!(f, "WAL replay mismatch: {detail}"),
            Self::Time(e) => write!(f, "time error: {e}"),
            Self::Store(e) => write!(f, "store error: {e}"),
            Self::Hash(e) => write!(f, "hash/cbor error: {e}"),
            Self::History(e) => write!(f, "history error: {e}"),
            Self::Ripple(e) => write!(f, "ripple error: {e}"),
            Self::Anchor(e) => write!(f, "anchor error: {e}"),
            Self::Spatial(e) => write!(f, "spatial error: {e}"),
        }
    }
}

impl std::error::Error for KernelAbiError {}

impl From<TimeError> for KernelAbiError {
    fn from(v: TimeError) -> Self {
        Self::Time(v)
    }
}

impl From<StoreError> for KernelAbiError {
    fn from(v: StoreError) -> Self {
        Self::Store(v)
    }
}

impl From<HashError> for KernelAbiError {
    fn from(v: HashError) -> Self {
        Self::Hash(v)
    }
}

impl From<HistoryError> for KernelAbiError {
    fn from(v: HistoryError) -> Self {
        Self::History(v)
    }
}

impl From<RippleError> for KernelAbiError {
    fn from(v: RippleError) -> Self {
        Self::Ripple(v)
    }
}

impl From<AnchorError> for KernelAbiError {
    fn from(v: AnchorError) -> Self {
        Self::Anchor(v)
    }
}

impl From<SpatialError> for KernelAbiError {
    fn from(v: SpatialError) -> Self {
        Self::Spatial(v)
    }
}

pub(crate) fn non_zero_u32(v: u32, field: &'static str) -> Result<NonZeroU32, KernelAbiError> {
    NonZeroU32::new(v).ok_or_else(|| KernelAbiError::invalid(format!("{field} must be >= 1")))
}

pub(crate) fn f64_to_non_neg_flicks(v: f64) -> Result<NonNegativeFlicks, KernelAbiError> {
    let f = Flicks::from_js_int53_f64(v)?;
    Ok(NonNegativeFlicks::try_new(f.as_i64())?)
}

pub(crate) fn f64_to_dur_flicks(v: f64) -> Result<DurationFlicks, KernelAbiError> {
    let f = Flicks::from_js_int53_f64(v)?;
    Ok(DurationFlicks::try_new(f.as_i64())?)
}

pub(crate) fn i64_to_js_f64(v: i64) -> Result<f64, KernelAbiError> {
    Ok(Flicks::from_i64(v).to_js_int53()?)
}

pub(crate) fn u64_to_js_f64(v: u64) -> Result<f64, KernelAbiError> {
    if v > MAX_JS_INT53 as u64 {
        return Err(KernelAbiError::Time(TimeError::OutOfJsInt53Bounds));
    }
    Ok(v as f64)
}

pub(crate) fn code_to_track_kind(code: u32) -> Result<TrackKind, KernelAbiError> {
    match code {
        0 => Ok(TrackKind::Main),
        1 => Ok(TrackKind::Overlay),
        2 => Ok(TrackKind::Audio),
        3 => Ok(TrackKind::Caption),
        _ => Err(KernelAbiError::invalid(format!(
            "unknown track_kind code {code}"
        ))),
    }
}

pub(crate) fn code_to_color_space(code: u32) -> Result<ColorSpaceId, KernelAbiError> {
    match code {
        0 => Ok(ColorSpaceId::Rec709),
        1 => Ok(ColorSpaceId::Bt2020Pq),
        2 => Ok(ColorSpaceId::Bt2020Hlg),
        _ => Err(KernelAbiError::invalid(format!(
            "unknown color_space code {code}"
        ))),
    }
}

pub(crate) fn code_to_fit_mode(code: u32) -> Result<FitMode, KernelAbiError> {
    match code {
        0 => Ok(FitMode::Contain),
        1 => Ok(FitMode::Cover),
        2 => Ok(FitMode::Native),
        _ => Err(KernelAbiError::invalid(format!(
            "unknown fit_mode code {code}"
        ))),
    }
}

pub(crate) fn code_to_audio_role(code: u32) -> Result<AudioStemRole, KernelAbiError> {
    match code {
        0 => Ok(AudioStemRole::Voice),
        1 => Ok(AudioStemRole::Music),
        2 => Ok(AudioStemRole::Other),
        _ => Err(KernelAbiError::invalid(format!(
            "unknown audio_role code {code}"
        ))),
    }
}

pub(crate) fn code_to_orphan_policy(code: u32) -> Result<OrphanAnchorPolicy, KernelAbiError> {
    match code {
        0 => Ok(OrphanAnchorPolicy::Detach),
        1 => Ok(OrphanAnchorPolicy::CascadeDelete),
        _ => Err(KernelAbiError::invalid(format!(
            "unknown orphan_policy code {code}"
        ))),
    }
}

pub(crate) fn parse_stage1_config_and_loudness(
    safe_and_thresholds_f64: &[f64],
    flags_u32: u32,
    loudness_and_pause_f64: &[f64],
) -> Result<(Stage1VerifyConfig, Option<AudioLoudnessProbe>), KernelAbiError> {
    if safe_and_thresholds_f64.len() != 9 {
        return Err(KernelAbiError::invalid(
            "safe_and_thresholds_f64 must have length 9",
        ));
    }
    if loudness_and_pause_f64.len() != 4 {
        return Err(KernelAbiError::invalid(
            "loudness_and_pause_f64 must have length 4",
        ));
    }
    let s = safe_and_thresholds_f64;
    let lp = loudness_and_pause_f64;
    let target_lufs = if s[6].is_nan() {
        None
    } else {
        Some((s[6], s[7]))
    };
    let pause_gap_bounds = if (flags_u32 & 0b1000) != 0 {
        Some(PauseGapBounds {
            min_pause_flicks: f64_to_dur_flicks(lp[2])?,
            max_pause_flicks: f64_to_dur_flicks(lp[3])?,
        })
    } else {
        None
    };
    let config = Stage1VerifyConfig {
        safe_zone: SafeZoneNorm {
            left: s[0],
            top: s[1],
            right: s[2],
            bottom: s[3],
        },
        min_luma_variance: s[4],
        max_true_peak_dbtp: s[5],
        target_lufs,
        max_clip_gain_linear: s[8],
        max_av_sync_drift_flicks: 0,
        check_visual_coverage: (flags_u32 & 0b0001) != 0,
        pause_gap_bounds,
    };
    let loudness = if (flags_u32 & 0b0010) != 0 {
        Some(AudioLoudnessProbe {
            integrated_lufs: if lp[0].is_nan() { None } else { Some(lp[0]) },
            true_peak_dbtp: lp[1],
            is_all_silence: (flags_u32 & 0b0100) != 0,
        })
    } else {
        None
    };
    Ok((config, loudness))
}

pub(crate) fn parse_caption_boxes_u32(
    snapshot: &TimelineSnapshot,
    caption_boxes_u32: &[u32],
) -> Result<Vec<CaptionBoxHint>, KernelAbiError> {
    if !caption_boxes_u32.len().is_multiple_of(4) {
        return Err(KernelAbiError::invalid(
            "caption_boxes_u32 length must be a multiple of 4",
        ));
    }
    let mut hints = Vec::with_capacity(caption_boxes_u32.len() / 4);
    for chunk in caption_boxes_u32.chunks_exact(4) {
        let t_idx = usize::try_from(chunk[0]).unwrap_or(usize::MAX);
        let i_idx = usize::try_from(chunk[1]).unwrap_or(usize::MAX);
        let track = snapshot
            .tracks()
            .get(t_idx)
            .ok_or_else(|| KernelAbiError::invalid("caption box track_idx out of bounds"))?;
        let item = track
            .items()
            .get(i_idx)
            .ok_or_else(|| KernelAbiError::invalid("caption box item_idx out of bounds"))?;
        let clip = item
            .as_clip()
            .ok_or_else(|| KernelAbiError::invalid("caption box item_idx refers to a Gap"))?;
        let dims = MasterDimensions::new(
            non_zero_u32(chunk[2], "caption_box.width_px")?,
            non_zero_u32(chunk[3], "caption_box.height_px")?,
        );
        hints.push(CaptionBoxHint {
            clip_id: clip.clip_id().clone(),
            box_dims: dims,
        });
    }
    Ok(hints)
}

pub(crate) fn parse_luma_inputs<'a>(
    summaries_f64: &[f64],
    sample_timestamps_f64: &[f64],
    sample_counts_u32: &[u32],
    samples_f32: &'a [f32],
) -> Result<Vec<FrameLumaInput<'a>>, KernelAbiError> {
    if !summaries_f64.len().is_multiple_of(3) {
        return Err(KernelAbiError::invalid(
            "luma_summaries_f64 length must be a multiple of 3",
        ));
    }
    if sample_timestamps_f64.len() != sample_counts_u32.len() {
        return Err(KernelAbiError::invalid(
            "luma_sample_timestamps_f64 and luma_sample_counts_u32 lengths must match",
        ));
    }
    let summary_count = summaries_f64.len() / 3;
    let total_frames = summary_count
        .checked_add(sample_timestamps_f64.len())
        .ok_or_else(|| KernelAbiError::invalid("luma frame count overflow"))?;
    if total_frames > MAX_LUMA_FRAMES {
        return Err(KernelAbiError::invalid(format!(
            "total luma frames {total_frames} exceeds MAX_LUMA_FRAMES ({MAX_LUMA_FRAMES})"
        )));
    }
    let mut sum_samples = 0usize;
    for &c in sample_counts_u32 {
        let count = usize::try_from(c)
            .map_err(|_| KernelAbiError::invalid("luma sample count overflow"))?;
        sum_samples = sum_samples
            .checked_add(count)
            .ok_or_else(|| KernelAbiError::invalid("luma sample count sum overflow"))?;
    }
    if sum_samples != samples_f32.len() {
        return Err(KernelAbiError::invalid(
            "sum(luma_sample_counts_u32) must equal luma_samples_f32.len()",
        ));
    }
    let mut out = Vec::with_capacity(total_frames);
    for chunk in summaries_f64.chunks_exact(3) {
        out.push(FrameLumaInput::Summary {
            timestamp_flicks: f64_to_non_neg_flicks(chunk[0])?,
            mean_y: chunk[1],
            variance_y: chunk[2],
        });
    }
    let mut cursor = 0usize;
    for (&ts, &count_u32) in sample_timestamps_f64.iter().zip(sample_counts_u32.iter()) {
        let count = usize::try_from(count_u32).unwrap_or(0);
        let end = cursor + count;
        out.push(FrameLumaInput::SamplesF32 {
            timestamp_flicks: f64_to_non_neg_flicks(ts)?,
            luma_y: &samples_f32[cursor..end],
        });
        cursor = end;
    }
    Ok(out)
}

pub(crate) fn encode_stage1_report(report: &Stage1Report) -> (Vec<u32>, Vec<f64>) {
    let findings = report.findings();
    let mut flat_u32 = Vec::with_capacity(3 + findings.len() * 4);
    let mut metrics_f64 = Vec::with_capacity(findings.len() * 3);
    flat_u32.push(u32::from(report.passed()));
    flat_u32.push(u32::from(report.truncated()));
    flat_u32.push(u32::try_from(findings.len()).unwrap_or(u32::MAX));
    for f in findings {
        flat_u32.push(u32::from(f.code.as_u16()));
        flat_u32.push(u32::from(f.severity.as_u8()));
        flat_u32.push(f.track_index.unwrap_or(u32::MAX));
        flat_u32.push(f.item_index.unwrap_or(u32::MAX));
        metrics_f64.push(f.timestamp_flicks.map_or(f64::NAN, |ts| ts.as_i64() as f64));
        metrics_f64.push(f.measured);
        metrics_f64.push(f.limit);
    }
    (flat_u32, metrics_f64)
}
