use muejam_kernel::time::{Flicks, MAX_JS_INT53, MIN_JS_INT53, RationalRate, TimeError};
use proptest::prelude::*;

const CANONICAL_RATES: &[RationalRate] = &[
    RationalRate::FPS_24,
    RationalRate::FPS_25,
    RationalRate::FPS_30,
    RationalRate::FPS_48,
    RationalRate::FPS_50,
    RationalRate::FPS_60,
    RationalRate::FPS_120,
    RationalRate::FPS_23_976,
    RationalRate::FPS_29_97,
    RationalRate::FPS_59_94,
    RationalRate::FPS_119_88,
    RationalRate::AUDIO_44_1KHZ,
    RationalRate::AUDIO_48KHZ,
    RationalRate::AUDIO_88_2KHZ,
    RationalRate::AUDIO_96KHZ,
    RationalRate::AUDIO_176_4KHZ,
    RationalRate::AUDIO_192KHZ,
    RationalRate::PTS_90KHZ,
];

fn i128_scale_oracle(val: i64, num: i64, den: i64) -> Result<Flicks, TimeError> {
    if den == 0 {
        return Err(TimeError::DivisionByZero);
    }
    let abs_prod = u128::from(val.unsigned_abs()) * u128::from(num.unsigned_abs());
    let abs_den = u128::from(den.unsigned_abs());
    let q = abs_prod / abs_den;
    let r = abs_prod % abs_den;
    let mag = if r * 2 >= abs_den { q + 1 } else { q };
    let is_neg = (val < 0) ^ (num < 0) ^ (den < 0);
    if mag == 0 {
        return Ok(Flicks::ZERO);
    }
    if is_neg {
        let min_mag = (i64::MAX as u128) + 1;
        if mag > min_mag {
            return Err(TimeError::Overflow);
        }
        if mag == min_mag {
            return Ok(Flicks(i64::MIN));
        }
        Ok(Flicks(-(mag as i64)))
    } else if mag > i64::MAX as u128 {
        Err(TimeError::Overflow)
    } else {
        Ok(Flicks(mag as i64))
    }
}

proptest! {
    #[test]
    fn time_prop_exact_rates_round_trip(
        rate_idx in 0usize..CANONICAL_RATES.len(),
        units in -1_000_000_000i64..=1_000_000_000i64,
    ) {
        let rate = CANONICAL_RATES[rate_idx];
        let flicks = Flicks::from_units_exact(units, rate).expect("units within i64");
        prop_assert_eq!(flicks.to_units_floor(rate).expect("floor"), units);
        prop_assert_eq!(flicks.to_units_rounded(rate).expect("rounded"), units);
    }

    #[test]
    fn time_prop_js_int53_round_trip(val in MIN_JS_INT53..=MAX_JS_INT53) {
        let f = Flicks::from_js_int53_i64(val).expect("in int53 bounds");
        let wire = f.to_js_int53().expect("lossless f64");
        let back = Flicks::from_js_int53_f64(wire).expect("round-trip");
        prop_assert_eq!(back, f);
    }

    #[test]
    fn time_prop_js_int53_rejects_out_of_bounds(delta in 1i64..=1_000_000_000i64) {
        let hi = Flicks(MAX_JS_INT53 + delta);
        let lo = Flicks(MIN_JS_INT53 - delta);
        prop_assert_eq!(hi.to_js_int53(), Err(TimeError::OutOfJsInt53Bounds));
        prop_assert_eq!(lo.to_js_int53(), Err(TimeError::OutOfJsInt53Bounds));
        prop_assert_eq!(Flicks::from_js_int53_i64(hi.as_i64()), Err(TimeError::OutOfJsInt53Bounds));
        prop_assert_eq!(Flicks::from_js_int53_i64(lo.as_i64()), Err(TimeError::OutOfJsInt53Bounds));
    }

    #[test]
    fn time_prop_checked_add_sub_matches_i128(a in any::<i64>(), b in any::<i64>()) {
        let sum_oracle = i64::try_from(i128::from(a) + i128::from(b)).map(Flicks).map_err(|_| TimeError::Overflow);
        let got = Flicks(a).checked_add(Flicks(b));
        prop_assert_eq!(got, sum_oracle);
        if let Ok(sum) = got {
            prop_assert_eq!(sum.checked_sub(Flicks(b)), Ok(Flicks(a)));
        }
    }

    #[test]
    fn time_prop_rational_scale_matches_oracle(
        val in any::<i64>(),
        num in -1_000_000i64..=1_000_000i64,
        den in -1_000_000i64..=1_000_000i64,
    ) {
        let expected = i128_scale_oracle(val, num, den);
        let actual = Flicks(val).checked_scale_rational(num, den);
        prop_assert_eq!(actual, expected);
    }

    #[test]
    fn time_prop_drop_frame_29_97_invariants(frames in 0i64..=500_000i64) {
        let f0 = Flicks::from_units_exact(frames, RationalRate::FPS_29_97).expect("f0");
        let f1 = Flicks::from_units_exact(frames + 1, RationalRate::FPS_29_97).expect("f1");
        let tc0 = f0.to_timecode_df(RationalRate::FPS_29_97).expect("tc0");
        let tc1 = f1.to_timecode_df(RationalRate::FPS_29_97).expect("tc1");
        prop_assert!(tc0.minutes < 60 && tc0.seconds < 60 && tc0.frames < 30);
        if tc0.seconds == 0 && tc0.minutes % 10 != 0 {
            prop_assert!(tc0.frames >= 2);
        }
        prop_assert!(tc0.to_string() < tc1.to_string());
    }
}
