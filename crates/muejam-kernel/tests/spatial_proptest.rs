use std::f64::consts::TAU;
use std::num::NonZeroU32;

use muejam_kernel::model::{FitMode, SpatialTransform, SpatialTransformSpec};
use muejam_kernel::spatial::{
    AffineMat3, CanvasDimensions, MasterDimensions, Point2D, evaluate_spatial_plan,
};
use proptest::prelude::*;

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn fit_mode_strategy() -> impl Strategy<Value = FitMode> {
    prop_oneof![
        Just(FitMode::Contain),
        Just(FitMode::Cover),
        Just(FitMode::Native),
    ]
}

fn nonzero_scale_strategy() -> impl Strategy<Value = f64> {
    prop_oneof![(-1e3_f64..=-1e-3_f64), (1e-3_f64..=1e3_f64)]
}

fn transform_strategy() -> impl Strategy<Value = SpatialTransform> {
    (
        -10.0_f64..=10.0_f64,
        -10.0_f64..=10.0_f64,
        0.0_f64..=1.0_f64,
        0.0_f64..=1.0_f64,
        nonzero_scale_strategy(),
        nonzero_scale_strategy(),
        -TAU..=TAU,
        fit_mode_strategy(),
    )
        .prop_filter_map(
            "valid spatial transform",
            |(px, py, ax, ay, sx, sy, rot, fit_mode)| {
                SpatialTransform::try_new(SpatialTransformSpec {
                    position_x_norm: px,
                    position_y_norm: py,
                    anchor_x_norm: ax,
                    anchor_y_norm: ay,
                    scale_x: sx,
                    scale_y: sy,
                    rotation_rad: rot,
                    fit_mode,
                    opacity_norm: 1.0,
                })
                .ok()
            },
        )
}

proptest! {
    #[test]
    fn spatial_proptest_anchor_fixed_point_and_composition_parity(
        cw in 320u32..=3840u32,
        ch in 240u32..=2160u32,
        mw in 320u32..=4096u32,
        mh in 240u32..=2160u32,
        tf in transform_strategy(),
    ) {
        let canvas = CanvasDimensions::new(nz(cw), nz(ch));
        let master = MasterDimensions::new(nz(mw), nz(mh));
        let plan = evaluate_spatial_plan(canvas, master, &tf).expect("valid plan");

        // 1. Anchor fixed point: M * (ax * w0, ay * h0) == (px * W, py * H).
        let anchor_local = Point2D::new(
            tf.anchor_x_norm() * plan.base_width_px(),
            tf.anchor_y_norm() * plan.base_height_px(),
        );
        let mapped = plan.matrix().transform_point(anchor_local);
        let expected_x = tf.position_x_norm() * f64::from(cw);
        let expected_y = tf.position_y_norm() * f64::from(ch);
        let tol = 1e-6 * (1.0 + expected_x.abs().max(expected_y.abs()));
        prop_assert!((mapped.x() - expected_x).abs() <= tol);
        prop_assert!((mapped.y() - expected_y).abs() <= tol);

        // 2. Closed-form matrix matches explicit 4-matrix product T(p) * R(theta) * S(s) * T(-a).
        let explicit = AffineMat3::translation(expected_x, expected_y)
            .mul(&AffineMat3::rotation_cw(tf.rotation_rad()))
            .mul(&AffineMat3::scale(tf.scale_x(), tf.scale_y()))
            .mul(&AffineMat3::translation(-anchor_local.x(), -anchor_local.y()));
        let actual_rows = plan.matrix().to_row_major_f64();
        let expected_rows = explicit.to_row_major_f64();
        for (&a, &b) in actual_rows.iter().zip(expected_rows.iter()) {
            let entry_tol = 1e-9 * (1.0 + b.abs());
            prop_assert!((a - b).abs() <= entry_tol);
        }
    }

    #[test]
    fn spatial_proptest_invertible_round_trip_and_determinant(
        cw in 320u32..=1920u32,
        ch in 240u32..=1080u32,
        mw in 320u32..=1920u32,
        mh in 240u32..=1080u32,
        tf in transform_strategy(),
        ux in 0.0_f64..=1.0_f64,
        uy in 0.0_f64..=1.0_f64,
    ) {
        let canvas = CanvasDimensions::new(nz(cw), nz(ch));
        let master = MasterDimensions::new(nz(mw), nz(mh));
        let plan = evaluate_spatial_plan(canvas, master, &tf).expect("valid plan");

        let expected_det = tf.scale_x() * tf.scale_y();
        let det_tol = 1e-9 * (1.0 + expected_det.abs());
        prop_assert!((plan.matrix().determinant() - expected_det).abs() <= det_tol);

        if let Some(inv) = plan.matrix().try_invert() {
            let local = Point2D::new(ux * plan.base_width_px(), uy * plan.base_height_px());
            let world = plan.matrix().transform_point(local);
            let back = inv.transform_point(world);
            let round_tol = 1e-5 * (1.0 + local.x().abs().max(local.y().abs()));
            prop_assert!((back.x() - local.x()).abs() <= round_tol);
            prop_assert!((back.y() - local.y()).abs() <= round_tol);
        }
    }
}
