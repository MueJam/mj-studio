use std::fmt;

use super::{FLICKS_PER_SECOND, Flicks, RationalRate, TimeError};

/// Formatted SMPTE video timecode (`HH:MM:SS:FF` NDF or `HH:MM:SS;FF` DF, `ADR-0001`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct Timecode {
    pub negative: bool,
    pub hours: u32,
    pub minutes: u8,
    pub seconds: u8,
    pub frames: u32,
    pub drop_frame: bool,
    pub nominal_fps: u16,
}

impl fmt::Display for Timecode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.negative {
            f.write_str("-")?;
        }
        let sep = if self.drop_frame { ';' } else { ':' };
        if self.nominal_fps >= 100 {
            write!(
                f,
                "{:02}:{:02}:{:02}{sep}{:03}",
                self.hours, self.minutes, self.seconds, self.frames
            )
        } else {
            write!(
                f,
                "{:02}:{:02}:{:02}{sep}{:02}",
                self.hours, self.minutes, self.seconds, self.frames
            )
        }
    }
}

fn nominal_video_fps(rate: RationalRate) -> Result<u16, TimeError> {
    match (rate.num(), rate.den()) {
        (24, 1) | (24_000, 1_001) => Ok(24),
        (25, 1) => Ok(25),
        (30, 1) | (30_000, 1_001) => Ok(30),
        (48, 1) => Ok(48),
        (50, 1) => Ok(50),
        (60, 1) | (60_000, 1_001) => Ok(60),
        (100, 1) => Ok(100),
        (120, 1) | (120_000, 1_001) => Ok(120),
        (num, den) => Err(TimeError::UnsupportedTimecodeRate { num, den }),
    }
}

fn drop_frame_params(rate: RationalRate) -> Result<(u16, u128, u128, u128), TimeError> {
    match (rate.num(), rate.den()) {
        (30_000, 1_001) => Ok((30, 2, 17_982, 1_798)),
        (60_000, 1_001) => Ok((60, 4, 35_964, 3_596)),
        (num, den) => Err(TimeError::UnsupportedDropFrameRate { num, den }),
    }
}

/// Computes non-negative truncated frame magnitude symmetrically via `unsigned_abs()` in `u128`.
fn magnitude_frames(flicks: Flicks, rate: RationalRate) -> u128 {
    let num = u128::from(flicks.as_i64().unsigned_abs()) * u128::from(rate.num());
    let den = (FLICKS_PER_SECOND as u128) * u128::from(rate.den());
    num / den
}

fn decompose_display_frames(
    display_frames: u128,
    nominal_fps: u16,
    negative: bool,
    drop_frame: bool,
) -> Result<Timecode, TimeError> {
    let fps = u128::from(nominal_fps);
    let frames_val = display_frames % fps;
    let total_secs = display_frames / fps;
    let secs_val = total_secs % 60;
    let total_mins = total_secs / 60;
    let mins_val = total_mins % 60;
    let hours_val = total_mins / 60;

    let hours = u32::try_from(hours_val).map_err(|_| TimeError::Overflow)?;
    let minutes = u8::try_from(mins_val).map_err(|_| TimeError::Overflow)?;
    let seconds = u8::try_from(secs_val).map_err(|_| TimeError::Overflow)?;
    let frames = u32::try_from(frames_val).map_err(|_| TimeError::Overflow)?;

    Ok(Timecode {
        negative,
        hours,
        minutes,
        seconds,
        frames,
        drop_frame,
        nominal_fps,
    })
}

impl Flicks {
    /// Formats a video timeline position as SMPTE Non-Drop-Frame (`HH:MM:SS:FF`).
    ///
    /// Rejects non-video rates (such as audio sample rates or 90 kHz PTS) loudly, and computes
    /// negative pre-roll symmetrically without emitting `-00:00:00:00`.
    pub fn to_timecode_ndf(self, rate: RationalRate) -> Result<Timecode, TimeError> {
        let nominal_fps = nominal_video_fps(rate)?;
        let total_frames = magnitude_frames(self, rate);
        let negative = self.0 < 0 && total_frames > 0;
        decompose_display_frames(total_frames, nominal_fps, negative, false)
    }

    /// Formats a `29.97` or `59.94` fps timeline position as SMPTE Drop-Frame (`HH:MM:SS;FF`).
    pub fn to_timecode_df(self, rate: RationalRate) -> Result<Timecode, TimeError> {
        let (nominal_fps, drop, frames_per_10_min, frames_per_short_min) = drop_frame_params(rate)?;
        let total_frames = magnitude_frames(self, rate);
        let negative = self.0 < 0 && total_frames > 0;

        let ten_min_blocks = total_frames / frames_per_10_min;
        let rem_frames = total_frames % frames_per_10_min;
        let extra = if rem_frames >= drop {
            drop * ((rem_frames - drop) / frames_per_short_min)
        } else {
            0
        };
        let display_frames = total_frames
            .checked_add(drop * 9 * ten_min_blocks)
            .and_then(|v| v.checked_add(extra))
            .ok_or(TimeError::Overflow)?;

        decompose_display_frames(display_frames, nominal_fps, negative, true)
    }
}
