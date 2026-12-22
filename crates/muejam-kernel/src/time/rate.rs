use std::cmp::Ordering;
use std::error::Error;
use std::fmt;
use std::num::NonZeroU32;

use super::{DurationFlicks, FLICKS_PER_SECOND};

const MAX_GCD_STEPS: u32 = 64;

/// Explicit domain errors returned by all checked timebase and wire operations.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum TimeError {
    Overflow,
    DivisionByZero,
    NegativeValue { value: i64 },
    NonPositiveDuration { value: i64 },
    InvalidRational { num: u32, den: u32 },
    InexactRate { num: u32, den: u32 },
    OutOfJsInt53Bounds,
    NonFiniteFloat,
    NonIntegerWireValue,
    UnsupportedTimecodeRate { num: u32, den: u32 },
    UnsupportedDropFrameRate { num: u32, den: u32 },
}

impl fmt::Display for TimeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::Overflow => f.write_str("flicks arithmetic overflowed i64 bounds"),
            Self::DivisionByZero => f.write_str("division by zero in flicks arithmetic"),
            Self::NegativeValue { value } => {
                write!(f, "expected non-negative flicks, got {value}")
            }
            Self::NonPositiveDuration { value } => {
                write!(f, "expected strictly positive duration flicks, got {value}")
            }
            Self::InvalidRational { num, den } => {
                write!(
                    f,
                    "rational rate must have positive num/den, got {num}/{den}"
                )
            }
            Self::InexactRate { num, den } => {
                write!(f, "rate {num}/{den} Hz does not divide Phi evenly")
            }
            Self::OutOfJsInt53Bounds => {
                f.write_str("flicks value exceeds JS int53 wire bounds (+/- 2^53 - 1)")
            }
            Self::NonFiniteFloat => f.write_str("expected finite floating-point time value"),
            Self::NonIntegerWireValue => {
                f.write_str("expected exact integer JS int53 flicks value")
            }
            Self::UnsupportedTimecodeRate { num, den } => {
                write!(
                    f,
                    "rate {num}/{den} Hz is not a supported video timecode rate"
                )
            }
            Self::UnsupportedDropFrameRate { num, den } => {
                write!(
                    f,
                    "drop-frame timecode requires 29.97 or 59.94 fps, got {num}/{den}"
                )
            }
        }
    }
}

impl Error for TimeError {}

/// Bounded iterative Euclidean GCD for `u32` (at most 47 steps for 32-bit Fibonacci inputs).
#[must_use]
pub(crate) const fn gcd_u32(mut a: u32, mut b: u32) -> u32 {
    let mut steps = 0;
    while b != 0 && steps < MAX_GCD_STEPS {
        let rem = a % b;
        a = b;
        b = rem;
        steps += 1;
    }
    a
}

const fn nonzero_const(value: u32) -> NonZeroU32 {
    match NonZeroU32::new(value) {
        Some(nz) => nz,
        None => NonZeroU32::MIN,
    }
}

/// Reduced positive rational rate `num / den` (units per second).
///
/// Implements mathematical ordering via exact `u64` cross-multiplication rather than
/// derived lexicographic field order.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct RationalRate {
    num: NonZeroU32,
    den: NonZeroU32,
}

impl RationalRate {
    pub const FPS_24: Self = Self::from_reduced_const(24, 1);
    pub const FPS_25: Self = Self::from_reduced_const(25, 1);
    pub const FPS_30: Self = Self::from_reduced_const(30, 1);
    pub const FPS_48: Self = Self::from_reduced_const(48, 1);
    pub const FPS_50: Self = Self::from_reduced_const(50, 1);
    pub const FPS_60: Self = Self::from_reduced_const(60, 1);
    pub const FPS_100: Self = Self::from_reduced_const(100, 1);
    pub const FPS_120: Self = Self::from_reduced_const(120, 1);
    pub const FPS_23_976: Self = Self::from_reduced_const(24_000, 1_001);
    pub const FPS_29_97: Self = Self::from_reduced_const(30_000, 1_001);
    pub const FPS_59_94: Self = Self::from_reduced_const(60_000, 1_001);
    pub const FPS_119_88: Self = Self::from_reduced_const(120_000, 1_001);
    pub const AUDIO_44_1KHZ: Self = Self::from_reduced_const(44_100, 1);
    pub const AUDIO_48KHZ: Self = Self::from_reduced_const(48_000, 1);
    pub const AUDIO_88_2KHZ: Self = Self::from_reduced_const(88_200, 1);
    pub const AUDIO_96KHZ: Self = Self::from_reduced_const(96_000, 1);
    pub const AUDIO_176_4KHZ: Self = Self::from_reduced_const(176_400, 1);
    pub const AUDIO_192KHZ: Self = Self::from_reduced_const(192_000, 1);
    pub const PTS_90KHZ: Self = Self::from_reduced_const(90_000, 1);

    const fn from_reduced_const(num: u32, den: u32) -> Self {
        let g = gcd_u32(num, den);
        Self {
            num: nonzero_const(num / g),
            den: nonzero_const(den / g),
        }
    }

    /// Constructs a GCD-reduced positive rational rate (`num / den` Hz).
    pub fn new(num: u32, den: u32) -> Result<Self, TimeError> {
        if num == 0 || den == 0 {
            return Err(TimeError::InvalidRational { num, den });
        }
        let g = gcd_u32(num, den);
        let red_num = NonZeroU32::new(num / g).ok_or(TimeError::InvalidRational { num, den })?;
        let red_den = NonZeroU32::new(den / g).ok_or(TimeError::InvalidRational { num, den })?;
        Ok(Self {
            num: red_num,
            den: red_den,
        })
    }

    /// Constructs an integer Hz rate (`hz / 1`).
    pub fn from_hz(hz: u32) -> Result<Self, TimeError> {
        Self::new(hz, 1)
    }

    #[must_use]
    pub const fn num(self) -> u32 {
        self.num.get()
    }

    #[must_use]
    pub const fn den(self) -> u32 {
        self.den.get()
    }

    /// Returns exact integer Flicks per unit `tau(p/q) = (Phi * q) / p` if divisible.
    pub fn flicks_per_unit_exact(self) -> Result<DurationFlicks, TimeError> {
        let numerator = i128::from(FLICKS_PER_SECOND) * i128::from(self.den.get());
        let denom = i128::from(self.num.get());
        if numerator % denom != 0 {
            return Err(TimeError::InexactRate {
                num: self.num.get(),
                den: self.den.get(),
            });
        }
        let ticks = i64::try_from(numerator / denom).map_err(|_| TimeError::Overflow)?;
        DurationFlicks::try_new(ticks)
    }
}

impl Ord for RationalRate {
    fn cmp(&self, other: &Self) -> Ordering {
        let lhs = u64::from(self.num.get()) * u64::from(other.den.get());
        let rhs = u64::from(other.num.get()) * u64::from(self.den.get());
        lhs.cmp(&rhs)
    }
}

impl PartialOrd for RationalRate {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
