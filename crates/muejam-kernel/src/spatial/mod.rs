pub mod bake;
pub mod matrix;

use crate::model::{Clip, GeneratorPayload, MediaPayload, SpatialTransform, TimelineConfig};

pub use bake::{
    CanvasDimensions, MasterDimensions, OrthogonalRotation, PixelAspectRatio, SpatialError,
    bake_master_dimensions, compute_fit_scale,
};
pub use matrix::{AffineMat3, CanvasRect, Point2D};

use matrix::clean_zero_f64;

/// Evaluated proxy-invariant spatial plan for a visual clip (`Eq. 2`, ready for `T-008` & `T-014`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct EvaluatedSpatialPlan {
    fit_scale: f64,
    base_width_px: f64,
    base_height_px: f64,
    matrix: AffineMat3,
    unit_quad_to_canvas: AffineMat3,
    unit_quad_to_ndc: AffineMat3,
    corners_canvas_px: [Point2D; 4],
    aabb_canvas_px: CanvasRect,
}

impl EvaluatedSpatialPlan {
    #[must_use]
    pub const fn fit_scale(&self) -> f64 {
        self.fit_scale
    }

    #[must_use]
    pub const fn base_width_px(&self) -> f64 {
        self.base_width_px
    }

    #[must_use]
    pub const fn base_height_px(&self) -> f64 {
        self.base_height_px
    }

    /// Eq. (2) pixel-space affine matrix mapping local draw rect `[0, w0] x [0, h0]` to canvas pixels.
    #[must_use]
    pub const fn matrix(&self) -> &AffineMat3 {
        &self.matrix
    }

    /// Proxy-invariant matrix mapping unit quad `[0, 1]^2` to canvas pixels (`M * S(w0, h0)`).
    #[must_use]
    pub const fn unit_quad_to_canvas(&self) -> &AffineMat3 {
        &self.unit_quad_to_canvas
    }

    /// WebGPU vertex matrix mapping unit quad `[0, 1]^2` to NDC `[-1, +1] x [+1, -1]`.
    #[must_use]
    pub const fn unit_quad_to_ndc(&self) -> &AffineMat3 {
        &self.unit_quad_to_ndc
    }

    /// Transformed quad corners `[TL, TR, BR, BL]` in canvas pixel coordinates.
    #[must_use]
    pub const fn corners_canvas_px(&self) -> &[Point2D; 4] {
        &self.corners_canvas_px
    }

    /// Axis-aligned bounding box of the transformed quad in canvas pixels.
    #[must_use]
    pub const fn aabb_canvas_px(&self) -> CanvasRect {
        self.aabb_canvas_px
    }
}

/// Evaluates `Eq. (2)` affine matrix, unit-quad/NDC transforms, corners, and AABB strictly from `MasterDimensions`.
pub fn evaluate_spatial_plan(
    canvas: CanvasDimensions,
    master: MasterDimensions,
    transform: &SpatialTransform,
) -> Result<EvaluatedSpatialPlan, SpatialError> {
    let fit_scale = compute_fit_scale(canvas, master, transform.fit_mode());
    let base_width_px = fit_scale * f64::from(master.width_px().get());
    let base_height_px = fit_scale * f64::from(master.height_px().get());
    if !fit_scale.is_finite() || !base_width_px.is_finite() || !base_height_px.is_finite() {
        return Err(SpatialError::NonFiniteOutput);
    }

    let cw = f64::from(canvas.width_px().get());
    let ch = f64::from(canvas.height_px().get());
    let (s, c) = transform.rotation_rad().sin_cos();
    let sx = transform.scale_x();
    let sy = transform.scale_y();
    let ax_w0 = transform.anchor_x_norm() * base_width_px;
    let ay_h0 = transform.anchor_y_norm() * base_height_px;
    let px_w = transform.position_x_norm() * cw;
    let py_h = transform.position_y_norm() * ch;

    let m00 = c * sx;
    let m01 = -s * sy;
    let m10 = s * sx;
    let m11 = c * sy;
    let m02 = px_w - m00 * ax_w0 - m01 * ay_h0;
    let m12 = py_h - m10 * ax_w0 - m11 * ay_h0;

    let matrix = AffineMat3::try_from_rows(m00, m01, m02, m10, m11, m12)?;
    let unit_quad_to_canvas = matrix.try_mul(&AffineMat3::scale(base_width_px, base_height_px))?;
    let unit_quad_to_ndc =
        AffineMat3::canvas_to_webgpu_ndc(canvas).try_mul(&unit_quad_to_canvas)?;

    let raw_corners = [
        unit_quad_to_canvas.transform_point(Point2D::new(0.0, 0.0)),
        unit_quad_to_canvas.transform_point(Point2D::new(1.0, 0.0)),
        unit_quad_to_canvas.transform_point(Point2D::new(1.0, 1.0)),
        unit_quad_to_canvas.transform_point(Point2D::new(0.0, 1.0)),
    ];
    let corners_canvas_px = [
        Point2D::try_finite(raw_corners[0].x(), raw_corners[0].y())?,
        Point2D::try_finite(raw_corners[1].x(), raw_corners[1].y())?,
        Point2D::try_finite(raw_corners[2].x(), raw_corners[2].y())?,
        Point2D::try_finite(raw_corners[3].x(), raw_corners[3].y())?,
    ];
    let aabb_canvas_px = CanvasRect::from_corners(&corners_canvas_px);

    Ok(EvaluatedSpatialPlan {
        fit_scale: clean_zero_f64(fit_scale),
        base_width_px: clean_zero_f64(base_width_px),
        base_height_px: clean_zero_f64(base_height_px),
        matrix,
        unit_quad_to_canvas,
        unit_quad_to_ndc,
        corners_canvas_px,
        aabb_canvas_px,
    })
}

/// Evaluates fixed-master visual clips (`Video`, `Image`, `Vector`, `Generator::Visual`); returns `Ok(None)` for audio/unmeasured captions.
pub fn evaluate_clip_spatial(
    config: &TimelineConfig,
    clip: &Clip,
) -> Result<Option<EvaluatedSpatialPlan>, SpatialError> {
    evaluate_clip_spatial_with_caption_box(config, clip, None)
}

/// Evaluates visual clips; consults `caption_box` strictly for `Caption` / `Generator::Caption` (never overriding raster master dims).
pub fn evaluate_clip_spatial_with_caption_box(
    config: &TimelineConfig,
    clip: &Clip,
    caption_box: Option<MasterDimensions>,
) -> Result<Option<EvaluatedSpatialPlan>, SpatialError> {
    let canvas = CanvasDimensions::new(config.width_px(), config.height_px());
    let resolved: Option<(MasterDimensions, &SpatialTransform)> = match clip.payload() {
        MediaPayload::Video(v) => Some((
            MasterDimensions::new(v.master_width_px(), v.master_height_px()),
            v.transform(),
        )),
        MediaPayload::Image(i) => Some((
            MasterDimensions::new(i.master_width_px(), i.master_height_px()),
            i.transform(),
        )),
        MediaPayload::Vector(v) => Some((
            MasterDimensions::new(v.master_width_px(), v.master_height_px()),
            v.transform(),
        )),
        MediaPayload::Generator(GeneratorPayload::Visual(g)) => Some((
            MasterDimensions::new(g.master_width_px(), g.master_height_px()),
            g.transform(),
        )),
        MediaPayload::Caption(c) => caption_box.map(|dims| (dims, c.transform())),
        MediaPayload::Generator(GeneratorPayload::Caption(g)) => {
            caption_box.map(|dims| (dims, g.transform()))
        }
        MediaPayload::Audio(_) | MediaPayload::Generator(GeneratorPayload::Audio(_)) => None,
    };

    match resolved {
        Some((master, transform)) => Ok(Some(evaluate_spatial_plan(canvas, master, transform)?)),
        None => Ok(None),
    }
}
