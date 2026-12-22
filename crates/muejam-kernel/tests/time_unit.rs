use muejam_kernel::time::{
    DurationFlicks, FLICKS_PER_MILLISECOND, FLICKS_PER_SECOND, Flicks, MAX_JS_INT53, MIN_JS_INT53,
    NonNegativeFlicks, RationalRate, TimeError,
};

#[test]
fn time_canonical_18_rates_exact_divisibility() {
    let cases: &[(RationalRate, i64)] = &[
        (RationalRate::FPS_24, 29_400_000),
        (RationalRate::FPS_25, 28_224_000),
        (RationalRate::FPS_30, 23_520_000),
        (RationalRate::FPS_48, 14_700_000),
        (RationalRate::FPS_50, 14_112_000),
        (RationalRate::FPS_60, 11_760_000),
        (RationalRate::FPS_120, 5_880_000),
        (RationalRate::FPS_23_976, 29_429_400),
        (RationalRate::FPS_29_97, 23_543_520),
        (RationalRate::FPS_59_94, 11_771_760),
        (RationalRate::FPS_119_88, 5_885_880),
        (RationalRate::AUDIO_44_1KHZ, 16_000),
        (RationalRate::AUDIO_48KHZ, 14_700),
        (RationalRate::AUDIO_88_2KHZ, 8_000),
        (RationalRate::AUDIO_96KHZ, 7_350),
        (RationalRate::AUDIO_176_4KHZ, 4_000),
        (RationalRate::AUDIO_192KHZ, 3_675),
        (RationalRate::PTS_90KHZ, 7_840),
    ];
    assert_eq!(FLICKS_PER_SECOND, 705_600_000);
    assert_eq!(FLICKS_PER_MILLISECOND, 705_600);
    for &(rate, expected_flicks) in cases {
        let per_unit = rate
            .flicks_per_unit_exact()
            .expect("canonical rate must be exact");
        assert_eq!(per_unit.as_i64(), expected_flicks);
    }
    let ms_rate = RationalRate::from_hz(1_000).expect("1 kHz valid");
    assert_eq!(
        ms_rate
            .flicks_per_unit_exact()
            .expect("1 kHz exact")
            .as_i64(),
        FLICKS_PER_MILLISECOND
    );
}

#[test]
fn time_rational_rate_gcd_inexact_and_math_ord() {
    let unreduced = RationalRate::new(48_000, 2_002).expect("valid rational");
    assert_eq!(unreduced, RationalRate::FPS_23_976);
    assert_eq!(unreduced.num(), 24_000);
    assert_eq!(unreduced.den(), 1_001);

    assert_eq!(
        RationalRate::new(0, 1),
        Err(TimeError::InvalidRational { num: 0, den: 1 })
    );
    assert_eq!(
        RationalRate::new(24, 0),
        Err(TimeError::InvalidRational { num: 24, den: 0 })
    );

    let us_rate = RationalRate::from_hz(1_000_000).expect("1 MHz valid");
    assert_eq!(
        us_rate.flicks_per_unit_exact(),
        Err(TimeError::InexactRate {
            num: 1_000_000,
            den: 1,
        })
    );
    let seven_hz = RationalRate::from_hz(7).expect("7 Hz valid");
    assert_eq!(
        seven_hz
            .flicks_per_unit_exact()
            .expect("7 divides Phi")
            .as_i64(),
        100_800_000
    );
    let eleven_hz = RationalRate::from_hz(11).expect("11 Hz valid");
    assert_eq!(
        eleven_hz.flicks_per_unit_exact(),
        Err(TimeError::InexactRate { num: 11, den: 1 })
    );

    // Mathematical ordering via u64 cross-multiplication (never lexicographic num/den).
    assert!(RationalRate::FPS_23_976 < RationalRate::FPS_24);
    assert!(RationalRate::FPS_24 < RationalRate::FPS_25);
    assert!(RationalRate::FPS_25 < RationalRate::FPS_29_97);
    assert!(RationalRate::FPS_29_97 < RationalRate::FPS_30);
    assert!(RationalRate::FPS_59_94 < RationalRate::FPS_60);
    assert!(RationalRate::FPS_119_88 < RationalRate::FPS_120);
}

#[test]
fn time_checked_arithmetic_and_i64_min_guards() {
    assert_eq!(
        Flicks(i64::MAX).checked_add(Flicks(1)),
        Err(TimeError::Overflow)
    );
    assert_eq!(
        Flicks(i64::MIN).checked_sub(Flicks(1)),
        Err(TimeError::Overflow)
    );
    assert_eq!(Flicks(i64::MIN).checked_neg(), Err(TimeError::Overflow));
    assert_eq!(Flicks(i64::MIN).checked_abs(), Err(TimeError::Overflow));
    assert_eq!(Flicks(i64::MIN).checked_mul(-1), Err(TimeError::Overflow));

    // Distinct checked_div error variants for rhs == 0 vs i64::MIN / -1.
    assert_eq!(Flicks(100).checked_div(0), Err(TimeError::DivisionByZero));
    assert_eq!(
        Flicks(i64::MIN).checked_div(0),
        Err(TimeError::DivisionByZero)
    );
    assert_eq!(Flicks(i64::MIN).checked_div(-1), Err(TimeError::Overflow));

    // checked_scale_rational: half-away-from-zero for even & odd denominators + i64::MIN safety.
    assert_eq!(Flicks(1).checked_scale_rational(1, 2), Ok(Flicks(1)));
    assert_eq!(Flicks(-1).checked_scale_rational(1, 2), Ok(Flicks(-1)));
    assert_eq!(Flicks(1).checked_scale_rational(1, 3), Ok(Flicks(0)));
    assert_eq!(Flicks(2).checked_scale_rational(1, 3), Ok(Flicks(1)));
    assert_eq!(Flicks(-2).checked_scale_rational(1, 3), Ok(Flicks(-1)));
    assert_eq!(
        Flicks(10).checked_scale_rational(1, 0),
        Err(TimeError::DivisionByZero)
    );
    assert_eq!(
        Flicks(i64::MIN).checked_scale_rational(1, 1),
        Ok(Flicks(i64::MIN))
    );
    assert_eq!(
        Flicks(i64::MIN).checked_scale_rational(i64::MIN, i64::MIN),
        Ok(Flicks(i64::MIN))
    );
    assert_eq!(
        Flicks(i64::MIN).checked_scale_rational(-1, 1),
        Err(TimeError::Overflow)
    );
}

#[test]
fn time_js_int53_wire_bounds_and_seconds_f64_guards() {
    assert_eq!(MAX_JS_INT53, 9_007_199_254_740_991);
    assert_eq!(MIN_JS_INT53, -9_007_199_254_740_991);

    assert_eq!(Flicks(MAX_JS_INT53).to_js_int53(), Ok(MAX_JS_INT53 as f64));
    assert_eq!(Flicks(MIN_JS_INT53).to_js_int53(), Ok(MIN_JS_INT53 as f64));
    assert_eq!(
        Flicks(MAX_JS_INT53 + 1).to_js_int53(),
        Err(TimeError::OutOfJsInt53Bounds)
    );
    assert_eq!(
        Flicks(MIN_JS_INT53 - 1).to_js_int53(),
        Err(TimeError::OutOfJsInt53Bounds)
    );

    assert_eq!(Flicks::from_js_int53_f64(-0.0), Ok(Flicks::ZERO));
    assert_eq!(
        Flicks::from_js_int53_f64(f64::NAN),
        Err(TimeError::NonFiniteFloat)
    );
    assert_eq!(
        Flicks::from_js_int53_f64(f64::INFINITY),
        Err(TimeError::NonFiniteFloat)
    );
    assert_eq!(
        Flicks::from_js_int53_f64(1.5),
        Err(TimeError::NonIntegerWireValue)
    );
    assert_eq!(
        Flicks::from_js_int53_f64(1e30),
        Err(TimeError::OutOfJsInt53Bounds)
    );

    // from_seconds_f64 boundary overflow without silent saturation.
    assert_eq!(Flicks::from_seconds_f64(-0.0), Ok(Flicks::ZERO));
    assert_eq!(Flicks::from_seconds_f64(1.5), Ok(Flicks(1_058_400_000)));
    assert_eq!(
        Flicks::from_seconds_f64(f64::NAN),
        Err(TimeError::NonFiniteFloat)
    );
    assert_eq!(Flicks::from_seconds_f64(1e30), Err(TimeError::Overflow));
    assert_eq!(
        Flicks::from_seconds_f64(13_071_672_387.9),
        Err(TimeError::Overflow)
    );
    assert_eq!(
        Flicks::from_seconds_f64(-13_071_672_387.9),
        Err(TimeError::Overflow)
    );
}

#[test]
fn time_non_negative_and_duration_domain_types() {
    assert_eq!(
        NonNegativeFlicks::try_new(0).map(NonNegativeFlicks::as_i64),
        Ok(0)
    );
    assert_eq!(
        NonNegativeFlicks::try_new(-1),
        Err(TimeError::NegativeValue { value: -1 })
    );
    assert_eq!(
        DurationFlicks::try_new(0),
        Err(TimeError::NonPositiveDuration { value: 0 })
    );
    assert_eq!(
        DurationFlicks::try_new(-5),
        Err(TimeError::NonPositiveDuration { value: -5 })
    );
    let dur = DurationFlicks::try_new(FLICKS_PER_SECOND).expect("positive duration");
    let end = NonNegativeFlicks::ZERO
        .checked_add_duration(dur)
        .expect("no overflow");
    assert_eq!(end.as_i64(), FLICKS_PER_SECOND);
    assert_eq!(
        NonNegativeFlicks::ZERO.checked_sub_to_delta(end),
        Ok(Flicks(-FLICKS_PER_SECOND))
    );
}

fn assert_df_tc(frames: i64, rate: RationalRate, expected: &str) {
    let got = Flicks::from_units_exact(frames, rate)
        .and_then(|f| f.to_timecode_df(rate))
        .map(|tc| tc.to_string());
    assert_eq!(got, Ok(expected.to_owned()));
}

#[test]
fn time_smpte_df_29_97_and_59_94_transitions() {
    assert_df_tc(0, RationalRate::FPS_29_97, "00:00:00;00");
    assert_df_tc(1_798, RationalRate::FPS_29_97, "00:00:59;28");
    assert_df_tc(1_799, RationalRate::FPS_29_97, "00:00:59;29");
    assert_df_tc(1_800, RationalRate::FPS_29_97, "00:01:00;02");
    assert_df_tc(17_981, RationalRate::FPS_29_97, "00:09:59;29");
    assert_df_tc(17_982, RationalRate::FPS_29_97, "00:10:00;00");

    assert_df_tc(3_599, RationalRate::FPS_59_94, "00:00:59;59");
    assert_df_tc(3_600, RationalRate::FPS_59_94, "00:01:00;04");
    assert_df_tc(35_963, RationalRate::FPS_59_94, "00:09:59;59");
    assert_df_tc(35_964, RationalRate::FPS_59_94, "00:10:00;00");
}

#[test]
fn time_smpte_ndf_padding_preroll_and_rejections() {
    let f120 = Flicks::from_units_exact(5, RationalRate::FPS_120).expect("exact 120");
    let tc120 = f120.to_timecode_ndf(RationalRate::FPS_120).expect("tc");
    assert_eq!(tc120.nominal_fps, 120);
    assert_eq!(tc120.to_string(), "00:00:00:005");

    let f100 = Flicks::from_units_exact(7, RationalRate::FPS_100).expect("exact 100");
    assert_eq!(
        f100.to_timecode_ndf(RationalRate::FPS_100)
            .expect("tc")
            .to_string(),
        "00:00:00:007"
    );

    // Symmetric negative pre-roll: -1 flick never prints -00:00:00:00; -1 frame prints -00:00:00:01.
    let neg_tiny = Flicks(-1)
        .to_timecode_ndf(RationalRate::FPS_30)
        .expect("tc");
    assert_eq!(neg_tiny.to_string(), "00:00:00:00");
    let neg_one_frame = Flicks::from_units_exact(-1, RationalRate::FPS_30).expect("exact 30");
    assert_eq!(
        neg_one_frame
            .to_timecode_ndf(RationalRate::FPS_30)
            .expect("tc")
            .to_string(),
        "-00:00:00:01"
    );
    // Extreme i64::MIN does not panic in timecode formatting.
    let min_tc = Flicks(i64::MIN)
        .to_timecode_ndf(RationalRate::FPS_30)
        .expect("i64::MIN fits u32 hours");
    assert!(min_tc.negative);

    // Non-video rates rejected loudly by NDF; non-DF rates rejected by DF.
    assert_eq!(
        Flicks::ZERO.to_timecode_ndf(RationalRate::AUDIO_48KHZ),
        Err(TimeError::UnsupportedTimecodeRate {
            num: 48_000,
            den: 1,
        })
    );
    assert_eq!(
        Flicks::ZERO.to_timecode_ndf(RationalRate::new(7, 3).expect("valid")),
        Err(TimeError::UnsupportedTimecodeRate { num: 7, den: 3 })
    );
    assert_eq!(
        Flicks::ZERO.to_timecode_df(RationalRate::FPS_30),
        Err(TimeError::UnsupportedDropFrameRate { num: 30, den: 1 })
    );
}

#[test]
fn time_seconds_millis_units_rounded_and_error_display() {
    assert_eq!(
        Flicks::from_seconds_i64(2),
        Ok(Flicks(2 * FLICKS_PER_SECOND))
    );
    assert_eq!(Flicks::from_seconds_i64(i64::MAX), Err(TimeError::Overflow));
    assert_eq!(
        Flicks::from_millis_i64(1_000),
        Ok(Flicks(FLICKS_PER_SECOND))
    );
    assert_eq!(Flicks::from_millis_i64(i64::MAX), Err(TimeError::Overflow));
    assert!((Flicks(FLICKS_PER_SECOND).to_seconds_f64() - 1.0).abs() < f64::EPSILON);

    let us_rate = RationalRate::from_hz(1_000_000).expect("1 MHz");
    assert_eq!(Flicks::from_units_rounded(1, us_rate), Ok(Flicks(706)));
    assert_eq!(Flicks::from_units_rounded(-1, us_rate), Ok(Flicks(-706)));
    assert!(!TimeError::OutOfJsInt53Bounds.to_string().is_empty());
}
