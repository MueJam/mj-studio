use std::f64::consts::FRAC_PI_2;
use std::num::NonZeroU32;

use muejam_kernel::model::{
    AssetSha256, AudioPayload, AudioStemRole, CaptionPayload, Clip, ClipId, ColorSpaceId, FitMode,
    GainLinear, MediaPayload, SpatialTransform, SpatialTransformSpec, SpeedMultiplier,
    TimelineConfig, VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::spatial::{
    AffineMat3, CanvasDimensions, MasterDimensions, OrthogonalRotation, PixelAspectRatio, Point2D,
    SpatialError, bake_master_dimensions, compute_fit_scale, evaluate_clip_spatial,
    evaluate_clip_spatial_with_caption_box, evaluate_spatial_plan,
};
use muejam_kernel::{DurationFlicks, NonNegativeFlicks, RationalRate};

const VALID_SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn approx_eq(a: f64, b: f64, eps: f64) -> bool {
    (a - b).abs() <= eps
}

fn assert_mat_close(actual: &AffineMat3, expected: [f64; 9], eps: f64) -> bool {
    let rows = actual.to_row_major_f64();
    rows.iter()
        .zip(expected)
        .all(|(&a, b)| approx_eq(a, b, eps))
}

#[test]
fn spatial_analytical_identity_cw_rotation_and_off_canvas() {
    let canvas = CanvasDimensions::new(nz(1920), nz(1080));
    let master = MasterDimensions::new(nz(1920), nz(1080));

    // Identity: 1920x1080 Contain in 1920x1080 => M = I_3.
    let id_plan = evaluate_spatial_plan(canvas, master, &SpatialTransform::identity()).expect("id");
    assert!(assert_mat_close(
        id_plan.matrix(),
        [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
        1e-12
    ));
    assert!(id_plan.aabb_canvas_px().intersects_canvas(canvas));

    // CW +90 deg (+pi/2) in +x right, +y down: local (100, 0) from anchor (0, 0) maps to (0, +100).
    let rot_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: 0.0,
        position_y_norm: 0.0,
        anchor_x_norm: 0.0,
        anchor_y_norm: 0.0,
        scale_x: 1.0,
        scale_y: 1.0,
        rotation_rad: FRAC_PI_2,
        fit_mode: FitMode::Native,
        opacity_norm: 1.0,
    })
    .expect("rot");
    let rot_plan =
        evaluate_spatial_plan(canvas, MasterDimensions::new(nz(100), nz(50)), &rot_tf).expect("p");
    let p_right = rot_plan.matrix().transform_point(Point2D::new(100.0, 0.0));
    let p_down = rot_plan.matrix().transform_point(Point2D::new(0.0, 50.0));
    assert!(approx_eq(p_right.x(), 0.0, 1e-12) && approx_eq(p_right.y(), 100.0, 1e-12));
    assert!(approx_eq(p_down.x(), -50.0, 1e-12) && approx_eq(p_down.y(), 0.0, 1e-12));

    // Off-canvas position (-0.5, 1.5) moves quad fully off-canvas -> intersects_canvas = false.
    let off_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: -1.5,
        position_y_norm: 2.5,
        scale_x: 0.5,
        scale_y: 0.5,
        ..SpatialTransformSpec::identity()
    })
    .expect("off");
    let off_plan = evaluate_spatial_plan(canvas, master, &off_tf).expect("off plan");
    assert!(!off_plan.aabb_canvas_px().intersects_canvas(canvas));
}

#[test]
fn spatial_fit_modes_and_zero_drift_720p_to_4k_proxy_swap() {
    let canvas = CanvasDimensions::new(nz(1920), nz(1080));
    let master_4k = MasterDimensions::new(nz(3840), nz(2160));
    let portrait_canvas = CanvasDimensions::new(nz(1080), nz(1920));

    // Contain vs Cover vs Native on 16:9 clip inside 9:16 canvas.
    assert!(approx_eq(
        compute_fit_scale(portrait_canvas, master_4k, FitMode::Contain),
        1080.0 / 3840.0,
        1e-12
    ));
    assert!(approx_eq(
        compute_fit_scale(portrait_canvas, master_4k, FitMode::Cover),
        1920.0 / 2160.0,
        1e-12
    ));
    assert!(approx_eq(
        compute_fit_scale(portrait_canvas, master_4k, FitMode::Native),
        1.0,
        1e-12
    ));

    // 720p proxy (1280x720) vs 4K master (3840x2160):
    // - Contain/Cover produce 0.0 px drift across matched 16:9 proxy vs master dims.
    // - Native binds strictly to MasterDimensions (3840x2160), NEVER proxy dims (1280x720).
    let proxy_720p = MasterDimensions::new(nz(1280), nz(720));
    for fit_mode in [FitMode::Contain, FitMode::Cover] {
        let tf = SpatialTransform::try_new(SpatialTransformSpec {
            position_x_norm: 0.35,
            position_y_norm: 0.62,
            anchor_x_norm: 0.25,
            anchor_y_norm: 0.75,
            scale_x: 1.25,
            scale_y: -0.8,
            rotation_rad: 0.42,
            fit_mode,
            opacity_norm: 0.9,
        })
        .expect("tf");
        let plan_4k = evaluate_spatial_plan(canvas, master_4k, &tf).expect("4k");
        let plan_720p = evaluate_spatial_plan(canvas, proxy_720p, &tf).expect("720p");
        for (a, b) in plan_4k
            .corners_canvas_px()
            .iter()
            .zip(plan_720p.corners_canvas_px().iter())
        {
            assert!(approx_eq(a.x(), b.x(), 1e-12) && approx_eq(a.y(), b.y(), 1e-12));
        }
    }
    let native_tf = SpatialTransform::try_new(SpatialTransformSpec {
        fit_mode: FitMode::Native,
        ..SpatialTransformSpec::identity()
    })
    .expect("native");
    let native_master = evaluate_spatial_plan(canvas, master_4k, &native_tf).expect("native");
    assert_eq!(
        (
            native_master.base_width_px(),
            native_master.base_height_px()
        ),
        (3840.0, 2160.0)
    );
}

#[test]
fn spatial_par_bake_anamorphic_and_portrait() {
    let par_4_3 = PixelAspectRatio::try_new(4, 3).expect("4:3");
    let hdv_0 =
        bake_master_dimensions(nz(1440), nz(1080), OrthogonalRotation::Deg0, par_4_3).expect("0");
    assert_eq!(
        (hdv_0.width_px().get(), hdv_0.height_px().get()),
        (1920, 1080)
    );
    let hdv_90 =
        bake_master_dimensions(nz(1440), nz(1080), OrthogonalRotation::Deg90, par_4_3).expect("90");
    assert_eq!(
        (hdv_90.width_px().get(), hdv_90.height_px().get()),
        (1080, 1920)
    );
    let dv = bake_master_dimensions(
        nz(720),
        nz(480),
        OrthogonalRotation::Deg0,
        PixelAspectRatio::try_new(40, 33).expect("40:33"),
    )
    .expect("dv");
    assert_eq!((dv.width_px().get(), dv.height_px().get()), (873, 480));
    assert_eq!(
        PixelAspectRatio::try_new(0, 1).unwrap_err(),
        SpatialError::InvalidPixelAspectRatio
    );
    assert_eq!(
        bake_master_dimensions(
            nz(1),
            nz(1080),
            OrthogonalRotation::Deg0,
            PixelAspectRatio::try_new(1, 10).expect("1:10")
        )
        .unwrap_err(),
        SpatialError::InvalidBakedDimension
    );
}

#[test]
fn spatial_tkhd_degrees_and_matrix_i32_min_guards() {
    assert_eq!(
        OrthogonalRotation::try_from_degrees(-90).expect("-90"),
        OrthogonalRotation::Deg270
    );
    assert_eq!(
        OrthogonalRotation::try_from_degrees(360).expect("360"),
        OrthogonalRotation::Deg0
    );
    assert_eq!(
        OrthogonalRotation::try_from_degrees(45).unwrap_err(),
        SpatialError::NonOrthogonalRotation
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(65536, 0, 0, 65536).expect("0"),
        OrthogonalRotation::Deg0
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(0, 65536, -65536, 0).expect("90"),
        OrthogonalRotation::Deg90
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(i32::MIN, 0, 0, i32::MIN).expect("180"),
        OrthogonalRotation::Deg180
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(0, -65536, 65536, 0).expect("270"),
        OrthogonalRotation::Deg270
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(0, i32::MAX, i32::MIN, 0).unwrap_err(),
        SpatialError::NonOrthogonalRotation
    );
    assert_eq!(
        OrthogonalRotation::try_from_tkhd_matrix(1, 0, 0, -1).unwrap_err(),
        SpatialError::NonOrthogonalRotation
    );
}

#[test]
fn spatial_webgpu_ndc_wgsl_packing_overflow_and_invert_guards() {
    let canvas = CanvasDimensions::new(nz(1920), nz(1080));
    let master = MasterDimensions::new(nz(1920), nz(1080));
    let plan = evaluate_spatial_plan(canvas, master, &SpatialTransform::identity()).expect("id");

    // WebGPU NDC maps (0,0) -> (-1, +1) and (1,1) -> (+1, -1).
    let tl = plan
        .unit_quad_to_ndc()
        .transform_point(Point2D::new(0.0, 0.0));
    let br = plan
        .unit_quad_to_ndc()
        .transform_point(Point2D::new(1.0, 1.0));
    assert!(approx_eq(tl.x(), -1.0, 1e-12) && approx_eq(tl.y(), 1.0, 1e-12));
    assert!(approx_eq(br.x(), 1.0, 1e-12) && approx_eq(br.y(), -1.0, 1e-12));

    // WGSL padded mat3x3<f32>: column-major with +0.0 (never -0.0) padding at lanes 3, 7, 11.
    let wgsl = plan
        .unit_quad_to_ndc()
        .try_to_wgsl_padded_f32()
        .expect("wgsl");
    assert_eq!(
        wgsl,
        [2.0, 0.0, 0.0, 0.0, 0.0, -2.0, 0.0, 0.0, -1.0, 1.0, 1.0, 0.0]
    );
    assert!(
        wgsl.iter()
            .filter(|&&v| v == 0.0)
            .all(|v| !v.is_sign_negative())
    );

    // f64 overflow (scale=1e308 * W) fails evaluate_spatial_plan; f32-only overflow fails WGSL pack.
    let huge_f64_tf = SpatialTransform::try_new(SpatialTransformSpec {
        scale_x: 1e308,
        ..SpatialTransformSpec::identity()
    })
    .expect("f64 tf");
    assert_eq!(
        evaluate_spatial_plan(canvas, master, &huge_f64_tf).unwrap_err(),
        SpatialError::NonFiniteOutput
    );
    let huge_f32_tf = SpatialTransform::try_new(SpatialTransformSpec {
        scale_x: 1e40,
        ..SpatialTransformSpec::identity()
    })
    .expect("tf");
    let huge_plan = evaluate_spatial_plan(canvas, master, &huge_f32_tf).expect("f64 ok");
    assert_eq!(
        huge_plan.matrix().try_to_wgsl_padded_f32().unwrap_err(),
        SpatialError::NonFiniteOutput
    );

    // Singular (scale_x = 0) and extreme-overflow inverses return None cleanly.
    let zero_tf = SpatialTransform::try_new(SpatialTransformSpec {
        scale_x: 0.0,
        ..SpatialTransformSpec::identity()
    })
    .expect("zero");
    assert!(
        evaluate_spatial_plan(canvas, master, &zero_tf)
            .expect("zero plan")
            .matrix()
            .try_invert()
            .is_none()
    );
    let huge_tx_mat = AffineMat3::translation(1e305, 0.0).mul(&AffineMat3::scale(1e-5, 1e-5));
    assert!(huge_tx_mat.try_invert().is_none());
}

fn make_test_clips() -> Result<(Clip, Clip, Clip), muejam_kernel::StoreError> {
    let sha = AssetSha256::try_new(VALID_SHA)?;
    let dur = DurationFlicks::try_new(1000).map_err(|_| muejam_kernel::StoreError::TimeOverflow)?;
    let tf = SpatialTransform::identity();

    let video = Clip::try_new(
        ClipId::try_new("v1")?,
        NonNegativeFlicks::ZERO,
        dur,
        MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
            asset_sha256: sha.clone(),
            master_width_px: nz(3840),
            master_height_px: nz(2160),
            color_space: ColorSpaceId::Rec709,
            source_in_flicks: NonNegativeFlicks::ZERO,
            speed: SpeedMultiplier::ONE,
            transform: tf,
            has_embedded_audio: false,
            gain_linear: GainLinear::UNITY,
            audio_muted: true,
        })),
        None,
    )?;
    let audio = Clip::try_new(
        ClipId::try_new("a1")?,
        NonNegativeFlicks::ZERO,
        dur,
        MediaPayload::Audio(AudioPayload::new(
            sha,
            nz(48_000),
            NonNegativeFlicks::ZERO,
            SpeedMultiplier::ONE,
            GainLinear::UNITY,
            AudioStemRole::Voice,
        )),
        None,
    )?;
    let caption = Clip::try_new(
        ClipId::try_new("c1")?,
        NonNegativeFlicks::ZERO,
        dur,
        MediaPayload::Caption(CaptionPayload::try_new("Hi", "Inter", 48.0, tf)?),
        None,
    )?;
    Ok((video, audio, caption))
}

#[test]
fn spatial_clip_bridge_and_caption_box_precedence() {
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let (video_clip, audio_clip, caption_clip) = make_test_clips().expect("clips");

    let v_plain = evaluate_clip_spatial(&cfg, &video_clip)
        .expect("v")
        .expect("some");
    let v_with_box = evaluate_clip_spatial_with_caption_box(
        &cfg,
        &video_clip,
        Some(MasterDimensions::new(nz(200), nz(80))),
    )
    .expect("v2")
    .expect("some");
    assert_eq!(v_plain, v_with_box);
    assert!(approx_eq(v_plain.fit_scale(), 0.5, 1e-12));
    assert!(
        evaluate_clip_spatial(&cfg, &audio_clip)
            .expect("a")
            .is_none()
    );
    assert!(
        evaluate_clip_spatial(&cfg, &caption_clip)
            .expect("c")
            .is_none()
    );
    let cap_plan = evaluate_clip_spatial_with_caption_box(
        &cfg,
        &caption_clip,
        Some(MasterDimensions::new(nz(400), nz(100))),
    )
    .expect("cap")
    .expect("some");
    assert!(approx_eq(cap_plan.base_width_px(), 1920.0, 1e-9));
}
