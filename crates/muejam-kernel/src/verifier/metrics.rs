use crate::time::NonNegativeFlicks;

use super::{
    AudioLoudnessProbe, FindingSink, FrameLumaInput, MAX_LUMA_FRAMES, MAX_LUMA_SAMPLES_PER_FRAME,
    Stage1VerifyConfig, VerifierCode, VerifierFinding, VerifierSeverity,
};

fn metric_finding(
    code: VerifierCode,
    timestamp_flicks: Option<NonNegativeFlicks>,
    measured: f64,
    limit: f64,
) -> VerifierFinding {
    VerifierFinding {
        code,
        severity: VerifierSeverity::HardFail,
        track_index: None,
        item_index: None,
        track_id: None,
        clip_id: None,
        timestamp_flicks,
        measured,
        limit,
    }
}

/// Validates `Stage1VerifyConfig` fail-closed before running rules.
pub(crate) fn validate_config(config: &Stage1VerifyConfig, sink: &mut FindingSink) -> bool {
    let sz = config.safe_zone;
    let sz_valid = sz.left.is_finite()
        && sz.top.is_finite()
        && sz.right.is_finite()
        && sz.bottom.is_finite()
        && sz.left >= 0.0
        && sz.left < sz.right
        && sz.right <= 1.0
        && sz.top >= 0.0
        && sz.top < sz.bottom
        && sz.bottom <= 1.0;
    if !sz_valid {
        sink.push(metric_finding(
            VerifierCode::NonFiniteMetricInput,
            None,
            sz.left,
            1.0,
        ));
        return false;
    }
    let lufs_valid = config
        .target_lufs
        .is_none_or(|(t, tol)| t.is_finite() && tol.is_finite() && tol >= 0.0);
    let pause_valid = config
        .pause_gap_bounds
        .is_none_or(|b| b.min_pause_flicks <= b.max_pause_flicks);
    let peak_valid =
        !config.max_true_peak_dbtp.is_nan() && config.max_true_peak_dbtp < f64::INFINITY;
    let ok = config.max_av_sync_drift_flicks >= 0
        && config.min_luma_variance.is_finite()
        && config.min_luma_variance >= 0.0
        && peak_valid
        && lufs_valid
        && config.max_clip_gain_linear.is_finite()
        && config.max_clip_gain_linear > 0.0
        && pause_valid;
    if !ok {
        sink.push(metric_finding(
            VerifierCode::NonFiniteMetricInput,
            None,
            config.min_luma_variance,
            0.0,
        ));
    }
    ok
}

fn compute_luma_variance_f32(samples: &[f32]) -> Option<f64> {
    if samples.is_empty() {
        return None;
    }
    let cap = samples.len().min(MAX_LUMA_SAMPLES_PER_FRAME);
    let mut mean = 0.0_f64;
    let mut m2 = 0.0_f64;
    for (idx, &raw) in samples[..cap].iter().enumerate() {
        if !raw.is_finite() {
            return None;
        }
        let x = f64::from(raw);
        let n = (idx + 1) as f64;
        let delta = x - mean;
        mean += delta / n;
        let delta2 = x - mean;
        m2 += delta * delta2;
    }
    Some(m2 / (cap as f64))
}

fn compute_luma_variance_u8(samples: &[u8]) -> Option<f64> {
    if samples.is_empty() {
        return None;
    }
    let cap = samples.len().min(MAX_LUMA_SAMPLES_PER_FRAME);
    let mut mean = 0.0_f64;
    let mut m2 = 0.0_f64;
    for (idx, &raw) in samples[..cap].iter().enumerate() {
        // Normalize 8-bit luma to [0.0, 1.0] so variance uses the exact same epsilon as SamplesF32.
        let x = f64::from(raw) / 255.0;
        let n = (idx + 1) as f64;
        let delta = x - mean;
        mean += delta / n;
        let delta2 = x - mean;
        m2 += delta * delta2;
    }
    Some(m2 / (cap as f64))
}

fn eval_luma_frame(frame: &FrameLumaInput<'_>) -> (NonNegativeFlicks, usize, Option<f64>) {
    match *frame {
        FrameLumaInput::SamplesF32 {
            timestamp_flicks,
            luma_y,
        } => (
            timestamp_flicks,
            luma_y.len(),
            compute_luma_variance_f32(luma_y),
        ),
        FrameLumaInput::SamplesU8 {
            timestamp_flicks,
            luma_y,
        } => (
            timestamp_flicks,
            luma_y.len(),
            compute_luma_variance_u8(luma_y),
        ),
        FrameLumaInput::Summary {
            timestamp_flicks,
            mean_y,
            variance_y,
        } => {
            let valid = mean_y.is_finite() && variance_y.is_finite() && variance_y >= 0.0;
            (timestamp_flicks, 0, valid.then_some(variance_y))
        }
    }
}

pub(crate) fn check_luma_frames(
    config: &Stage1VerifyConfig,
    frames: &[FrameLumaInput<'_>],
    sink: &mut FindingSink,
) {
    if frames.len() > MAX_LUMA_FRAMES {
        sink.push(metric_finding(
            VerifierCode::TimelineBoundsExceeded,
            None,
            frames.len() as f64,
            MAX_LUMA_FRAMES as f64,
        ));
    }
    let cap = frames.len().min(MAX_LUMA_FRAMES);
    for frame in &frames[..cap] {
        if sink.is_full() {
            break;
        }
        let (ts, sample_len, var_opt) = eval_luma_frame(frame);
        if sample_len > MAX_LUMA_SAMPLES_PER_FRAME {
            sink.push(metric_finding(
                VerifierCode::TimelineBoundsExceeded,
                Some(ts),
                sample_len as f64,
                MAX_LUMA_SAMPLES_PER_FRAME as f64,
            ));
        }
        match var_opt {
            None => sink.push(metric_finding(
                VerifierCode::NonFiniteMetricInput,
                Some(ts),
                f64::NAN,
                config.min_luma_variance,
            )),
            Some(var) if var <= config.min_luma_variance => sink.push(metric_finding(
                VerifierCode::BlankFrameLuma,
                Some(ts),
                var,
                config.min_luma_variance,
            )),
            Some(_) => {}
        }
    }
}

pub(crate) fn check_audio_loudness(
    config: &Stage1VerifyConfig,
    probe: AudioLoudnessProbe,
    sink: &mut FindingSink,
) {
    // Digital silence yields -inf dBTP (20*log10(0)); allow -inf while failing closed on NaN/+inf.
    if probe.true_peak_dbtp.is_nan() || probe.true_peak_dbtp == f64::INFINITY {
        sink.push(metric_finding(
            VerifierCode::NonFiniteMetricInput,
            None,
            probe.true_peak_dbtp,
            config.max_true_peak_dbtp,
        ));
    } else if probe.true_peak_dbtp > config.max_true_peak_dbtp {
        sink.push(metric_finding(
            VerifierCode::TruePeakCeilingExceeded,
            None,
            probe.true_peak_dbtp,
            config.max_true_peak_dbtp,
        ));
    }

    if probe.is_all_silence {
        return;
    }
    let Some((target, tol)) = config.target_lufs else {
        return;
    };
    match probe.integrated_lufs {
        Some(lufs) if lufs.is_finite() => {
            if (lufs - target).abs() > tol {
                sink.push(metric_finding(
                    VerifierCode::LoudnessOutOfBounds,
                    None,
                    lufs,
                    target,
                ));
            }
        }
        _ => sink.push(metric_finding(
            VerifierCode::NonFiniteMetricInput,
            None,
            probe.integrated_lufs.unwrap_or(f64::NAN),
            target,
        )),
    }
}
