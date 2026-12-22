mod rate;
mod timecode;

pub use rate::{RationalRate, TimeError};
pub use timecode::Timecode;

/// Universal Meta Flicks timebase ticks per second (`2^9 * 3^2 * 5^5 * 7^2`, Eq. 1).
pub const FLICKS_PER_SECOND: i64 = 705_600_000;

/// Exact integer Flicks per millisecond (`705,600`).
pub const FLICKS_PER_MILLISECOND: i64 = FLICKS_PER_SECOND / 1_000;

/// Maximum exact positive JS `int53` Flicks wire value (`+147.75` days).
pub const MAX_JS_INT53: i64 = (1_i64 << 53) - 1;

/// Minimum exact negative JS `int53` Flicks wire value (`-147.75` days).
pub const MIN_JS_INT53: i64 = -MAX_JS_INT53;

const MAX_WHOLE_SECONDS_I64: i64 = i64::MAX / FLICKS_PER_SECOND;

/// Signed `i64` Meta Flicks tick count (414.22-year internal span).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Ord, PartialOrd, Hash)]
#[repr(transparent)]
pub struct Flicks(pub i64);

/// Non-negative Flicks timestamp (`>= 0`, timeline start positions & source in-points).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Ord, PartialOrd, Hash)]
#[repr(transparent)]
pub struct NonNegativeFlicks(i64);

/// Strictly positive Flicks duration (`>= 1`, zero-duration clips unrepresentable).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
#[repr(transparent)]
pub struct DurationFlicks(i64);

pub(crate) fn scale_u128_rounded(
    abs_prod: u128,
    abs_den: u128,
    is_neg: bool,
) -> Result<i64, TimeError> {
    let quotient = abs_prod / abs_den;
    let remainder = abs_prod % abs_den;
    let mag = if remainder * 2 >= abs_den {
        quotient.checked_add(1).ok_or(TimeError::Overflow)?
    } else {
        quotient
    };
    if mag == 0 {
        return Ok(0);
    }
    if is_neg {
        let min_mag = (i64::MAX as u128) + 1;
        if mag > min_mag {
            return Err(TimeError::Overflow);
        }
        if mag == min_mag {
            return Ok(i64::MIN);
        }
        let pos = i64::try_from(mag).map_err(|_| TimeError::Overflow)?;
        Ok(-pos)
    } else {
        i64::try_from(mag).map_err(|_| TimeError::Overflow)
    }
}

impl Flicks {
    pub const ZERO: Self = Self(0);

    #[must_use]
    pub const fn from_i64(value: i64) -> Self {
        Self(value)
    }

    #[must_use]
    pub const fn as_i64(self) -> i64 {
        self.0
    }

    pub fn from_seconds_i64(seconds: i64) -> Result<Self, TimeError> {
        seconds
            .checked_mul(FLICKS_PER_SECOND)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    /// Converts finite seconds to Flicks via `trunc + fract` in `i128` without float saturation.
    pub fn from_seconds_f64(seconds: f64) -> Result<Self, TimeError> {
        if !seconds.is_finite() {
            return Err(TimeError::NonFiniteFloat);
        }
        let whole_sec = seconds.trunc();
        if whole_sec.abs() > MAX_WHOLE_SECONDS_I64 as f64 {
            return Err(TimeError::Overflow);
        }
        let frac_sec = seconds - whole_sec;
        let whole_flicks = i128::from(whole_sec as i64) * i128::from(FLICKS_PER_SECOND);
        let frac_flicks = (frac_sec * FLICKS_PER_SECOND as f64).round() as i128;
        let total = whole_flicks + frac_flicks;
        i64::try_from(total)
            .map(Self)
            .map_err(|_| TimeError::Overflow)
    }

    #[must_use]
    pub fn to_seconds_f64(self) -> f64 {
        self.0 as f64 / FLICKS_PER_SECOND as f64
    }

    pub fn from_millis_i64(duration_ms: i64) -> Result<Self, TimeError> {
        duration_ms
            .checked_mul(FLICKS_PER_MILLISECOND)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn from_units_exact(units: i64, rate: RationalRate) -> Result<Self, TimeError> {
        let per_unit = rate.flicks_per_unit_exact()?;
        let total = i128::from(units) * i128::from(per_unit.as_i64());
        i64::try_from(total)
            .map(Self)
            .map_err(|_| TimeError::Overflow)
    }

    pub fn from_units_rounded(units: i64, rate: RationalRate) -> Result<Self, TimeError> {
        let abs_prod =
            u128::from(units.unsigned_abs()) * u128::from(rate.den()) * (FLICKS_PER_SECOND as u128);
        let scaled = scale_u128_rounded(abs_prod, u128::from(rate.num()), units < 0)?;
        Ok(Self(scaled))
    }

    pub fn to_units_floor(self, rate: RationalRate) -> Result<i64, TimeError> {
        let num = i128::from(self.0) * i128::from(rate.num());
        let den = i128::from(FLICKS_PER_SECOND) * i128::from(rate.den());
        i64::try_from(num.div_euclid(den)).map_err(|_| TimeError::Overflow)
    }

    pub fn to_units_rounded(self, rate: RationalRate) -> Result<i64, TimeError> {
        let abs_prod = u128::from(self.0.unsigned_abs()) * u128::from(rate.num());
        let abs_den = (FLICKS_PER_SECOND as u128) * u128::from(rate.den());
        scale_u128_rounded(abs_prod, abs_den, self.0 < 0)
    }

    #[must_use]
    pub const fn is_js_int53(self) -> bool {
        self.0 >= MIN_JS_INT53 && self.0 <= MAX_JS_INT53
    }

    pub fn to_js_int53(self) -> Result<f64, TimeError> {
        if !self.is_js_int53() {
            return Err(TimeError::OutOfJsInt53Bounds);
        }
        Ok(self.0 as f64)
    }

    pub fn from_js_int53_i64(value: i64) -> Result<Self, TimeError> {
        let candidate = Self(value);
        if !candidate.is_js_int53() {
            return Err(TimeError::OutOfJsInt53Bounds);
        }
        Ok(candidate)
    }

    pub fn from_js_int53_f64(value: f64) -> Result<Self, TimeError> {
        if !value.is_finite() {
            return Err(TimeError::NonFiniteFloat);
        }
        if value.fract() != 0.0 {
            return Err(TimeError::NonIntegerWireValue);
        }
        if value < MIN_JS_INT53 as f64 || value > MAX_JS_INT53 as f64 {
            return Err(TimeError::OutOfJsInt53Bounds);
        }
        Ok(Self(if value == 0.0 { 0 } else { value as i64 }))
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, TimeError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn checked_sub(self, rhs: Self) -> Result<Self, TimeError> {
        self.0
            .checked_sub(rhs.0)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn checked_mul(self, factor: i64) -> Result<Self, TimeError> {
        self.0
            .checked_mul(factor)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn checked_div(self, rhs: i64) -> Result<Self, TimeError> {
        if rhs == 0 {
            return Err(TimeError::DivisionByZero);
        }
        self.0.checked_div(rhs).map(Self).ok_or(TimeError::Overflow)
    }

    pub fn checked_neg(self) -> Result<Self, TimeError> {
        self.0.checked_neg().map(Self).ok_or(TimeError::Overflow)
    }

    pub fn checked_abs(self) -> Result<Self, TimeError> {
        self.0.checked_abs().map(Self).ok_or(TimeError::Overflow)
    }

    /// Exact `u128` half-away-from-zero rational scaling (`self * num / den`), safe on `i64::MIN`.
    pub fn checked_scale_rational(self, num: i64, den: i64) -> Result<Self, TimeError> {
        if den == 0 {
            return Err(TimeError::DivisionByZero);
        }
        let abs_prod = u128::from(self.0.unsigned_abs()) * u128::from(num.unsigned_abs());
        let abs_den = u128::from(den.unsigned_abs());
        let is_neg = (self.0 < 0) ^ (num < 0) ^ (den < 0);
        scale_u128_rounded(abs_prod, abs_den, is_neg).map(Self)
    }
}

impl NonNegativeFlicks {
    pub const ZERO: Self = Self(0);

    pub fn try_new(value: i64) -> Result<Self, TimeError> {
        if value < 0 {
            return Err(TimeError::NegativeValue { value });
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn as_i64(self) -> i64 {
        self.0
    }

    #[must_use]
    pub const fn as_flicks(self) -> Flicks {
        Flicks(self.0)
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, TimeError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn checked_add_duration(self, duration: DurationFlicks) -> Result<Self, TimeError> {
        self.0
            .checked_add(duration.as_i64())
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn checked_sub_to_delta(self, rhs: Self) -> Result<Flicks, TimeError> {
        self.as_flicks().checked_sub(rhs.as_flicks())
    }

    pub fn to_js_int53(self) -> Result<f64, TimeError> {
        self.as_flicks().to_js_int53()
    }

    pub fn from_js_int53_f64(value: f64) -> Result<Self, TimeError> {
        Self::try_new(Flicks::from_js_int53_f64(value)?.as_i64())
    }
}

impl DurationFlicks {
    pub const MIN: Self = Self(1);

    pub fn try_new(value: i64) -> Result<Self, TimeError> {
        if value < 1 {
            return Err(TimeError::NonPositiveDuration { value });
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn as_i64(self) -> i64 {
        self.0
    }

    #[must_use]
    pub const fn as_flicks(self) -> Flicks {
        Flicks(self.0)
    }

    #[must_use]
    pub const fn as_non_negative(self) -> NonNegativeFlicks {
        NonNegativeFlicks(self.0)
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, TimeError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(TimeError::Overflow)
    }

    pub fn to_js_int53(self) -> Result<f64, TimeError> {
        self.as_flicks().to_js_int53()
    }

    pub fn from_js_int53_f64(value: f64) -> Result<Self, TimeError> {
        Self::try_new(Flicks::from_js_int53_f64(value)?.as_i64())
    }
}
