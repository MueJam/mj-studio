use super::bake::{CanvasDimensions, SpatialError};

const DETERMINANT_EPSILON: f64 = 1e-12;

#[inline]
pub(crate) fn clean_zero_f64(v: f64) -> f64 {
    if v == 0.0 { 0.0 } else { v }
}

#[inline]
fn clean_finite_f64(v: f64) -> Result<f64, SpatialError> {
    if !v.is_finite() {
        return Err(SpatialError::NonFiniteOutput);
    }
    Ok(clean_zero_f64(v))
}

#[inline]
fn clean_finite_f32(v: f64) -> Result<f32, SpatialError> {
    let casted = v as f32;
    if !casted.is_finite() {
        return Err(SpatialError::NonFiniteOutput);
    }
    Ok(if casted == 0.0 { 0.0 } else { casted })
}

/// 2D screen-space point (`+x` right, `+y` down).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct Point2D {
    x: f64,
    y: f64,
}

impl Point2D {
    #[must_use]
    pub fn new(x: f64, y: f64) -> Self {
        Self {
            x: clean_zero_f64(x),
            y: clean_zero_f64(y),
        }
    }

    pub(crate) fn try_finite(x: f64, y: f64) -> Result<Self, SpatialError> {
        Ok(Self {
            x: clean_finite_f64(x)?,
            y: clean_finite_f64(y)?,
        })
    }

    #[must_use]
    pub const fn x(self) -> f64 {
        self.x
    }

    #[must_use]
    pub const fn y(self) -> f64 {
        self.y
    }
}

/// Axis-aligned bounding box in canvas pixel coordinates (for `T-008` bounds & `T-014` culling).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct CanvasRect {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

impl CanvasRect {
    pub(crate) fn from_corners(corners: &[Point2D; 4]) -> Self {
        let mut min_x = corners[0].x();
        let mut max_x = corners[0].x();
        let mut min_y = corners[0].y();
        let mut max_y = corners[0].y();
        for pt in &corners[1..] {
            min_x = min_x.min(pt.x());
            max_x = max_x.max(pt.x());
            min_y = min_y.min(pt.y());
            max_y = max_y.max(pt.y());
        }
        Self {
            min_x: clean_zero_f64(min_x),
            min_y: clean_zero_f64(min_y),
            max_x: clean_zero_f64(max_x),
            max_y: clean_zero_f64(max_y),
        }
    }

    #[must_use]
    pub const fn min_x(self) -> f64 {
        self.min_x
    }

    #[must_use]
    pub const fn min_y(self) -> f64 {
        self.min_y
    }

    #[must_use]
    pub const fn max_x(self) -> f64 {
        self.max_x
    }

    #[must_use]
    pub const fn max_y(self) -> f64 {
        self.max_y
    }

    /// Returns `true` if this AABB overlaps the canvas pixel region `[0, W] x [0, H]`.
    #[must_use]
    pub fn intersects_canvas(self, canvas: CanvasDimensions) -> bool {
        let cw = f64::from(canvas.width_px().get());
        let ch = f64::from(canvas.height_px().get());
        self.max_x >= 0.0 && self.min_x <= cw && self.max_y >= 0.0 && self.min_y <= ch
    }
}

/// 2D homogeneous 3×3 affine transform matrix (`[[m00, m01, m02], [m10, m11, m12], [0, 0, 1]]`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct AffineMat3 {
    m00: f64,
    m01: f64,
    m02: f64,
    m10: f64,
    m11: f64,
    m12: f64,
}

impl AffineMat3 {
    #[must_use]
    pub const fn identity() -> Self {
        Self {
            m00: 1.0,
            m01: 0.0,
            m02: 0.0,
            m10: 0.0,
            m11: 1.0,
            m12: 0.0,
        }
    }

    pub(crate) fn try_from_rows(
        m00: f64,
        m01: f64,
        m02: f64,
        m10: f64,
        m11: f64,
        m12: f64,
    ) -> Result<Self, SpatialError> {
        Ok(Self {
            m00: clean_finite_f64(m00)?,
            m01: clean_finite_f64(m01)?,
            m02: clean_finite_f64(m02)?,
            m10: clean_finite_f64(m10)?,
            m11: clean_finite_f64(m11)?,
            m12: clean_finite_f64(m12)?,
        })
    }

    #[must_use]
    pub fn translation(tx: f64, ty: f64) -> Self {
        Self {
            m00: 1.0,
            m01: 0.0,
            m02: clean_zero_f64(tx),
            m10: 0.0,
            m11: 1.0,
            m12: clean_zero_f64(ty),
        }
    }

    /// Clockwise rotation matrix in `+x` right, `+y` down screen space.
    #[must_use]
    pub fn rotation_cw(theta_rad: f64) -> Self {
        let (s, c) = theta_rad.sin_cos();
        Self {
            m00: clean_zero_f64(c),
            m01: clean_zero_f64(-s),
            m02: 0.0,
            m10: clean_zero_f64(s),
            m11: clean_zero_f64(c),
            m12: 0.0,
        }
    }

    #[must_use]
    pub fn scale(sx: f64, sy: f64) -> Self {
        Self {
            m00: clean_zero_f64(sx),
            m01: 0.0,
            m02: 0.0,
            m10: 0.0,
            m11: clean_zero_f64(sy),
            m12: 0.0,
        }
    }

    /// Maps canvas pixel space `[0, W] x [0, H]` (`+y` down) into WebGPU NDC `[-1, +1] x [+1, -1]` (`+y` up).
    #[must_use]
    pub fn canvas_to_webgpu_ndc(canvas: CanvasDimensions) -> Self {
        let cw = f64::from(canvas.width_px().get());
        let ch = f64::from(canvas.height_px().get());
        Self {
            m00: 2.0 / cw,
            m01: 0.0,
            m02: -1.0,
            m10: 0.0,
            m11: -2.0 / ch,
            m12: 1.0,
        }
    }

    /// Matrix multiplication `self * rhs` (column-vector composition).
    #[must_use]
    pub fn mul(&self, rhs: &Self) -> Self {
        Self {
            m00: clean_zero_f64(self.m00 * rhs.m00 + self.m01 * rhs.m10),
            m01: clean_zero_f64(self.m00 * rhs.m01 + self.m01 * rhs.m11),
            m02: clean_zero_f64(self.m00 * rhs.m02 + self.m01 * rhs.m12 + self.m02),
            m10: clean_zero_f64(self.m10 * rhs.m00 + self.m11 * rhs.m10),
            m11: clean_zero_f64(self.m10 * rhs.m01 + self.m11 * rhs.m11),
            m12: clean_zero_f64(self.m10 * rhs.m02 + self.m11 * rhs.m12 + self.m12),
        }
    }

    pub(crate) fn try_mul(&self, rhs: &Self) -> Result<Self, SpatialError> {
        Self::try_from_rows(
            self.m00 * rhs.m00 + self.m01 * rhs.m10,
            self.m00 * rhs.m01 + self.m01 * rhs.m11,
            self.m00 * rhs.m02 + self.m01 * rhs.m12 + self.m02,
            self.m10 * rhs.m00 + self.m11 * rhs.m10,
            self.m10 * rhs.m01 + self.m11 * rhs.m11,
            self.m10 * rhs.m02 + self.m11 * rhs.m12 + self.m12,
        )
    }

    #[must_use]
    pub fn transform_point(&self, pt: Point2D) -> Point2D {
        Point2D::new(
            self.m00 * pt.x() + self.m01 * pt.y() + self.m02,
            self.m10 * pt.x() + self.m11 * pt.y() + self.m12,
        )
    }

    #[must_use]
    pub fn determinant(&self) -> f64 {
        clean_zero_f64(self.m00 * self.m11 - self.m01 * self.m10)
    }

    /// Computes exact analytical affine inverse, returning `None` if singular or non-finite.
    #[must_use]
    pub fn try_invert(&self) -> Option<Self> {
        let det = self.determinant();
        if !det.is_finite() || det.abs() <= DETERMINANT_EPSILON {
            return None;
        }
        let inv_det = 1.0 / det;
        let m00 = self.m11 * inv_det;
        let m01 = -self.m01 * inv_det;
        let m10 = -self.m10 * inv_det;
        let m11 = self.m00 * inv_det;
        let m02 = -(m00 * self.m02 + m01 * self.m12);
        let m12 = -(m10 * self.m02 + m11 * self.m12);
        Self::try_from_rows(m00, m01, m02, m10, m11, m12).ok()
    }

    #[must_use]
    pub const fn to_row_major_f64(&self) -> [f64; 9] {
        [
            self.m00, self.m01, self.m02, self.m10, self.m11, self.m12, 0.0, 0.0, 1.0,
        ]
    }

    #[must_use]
    pub const fn to_col_major_f64(&self) -> [f64; 9] {
        [
            self.m00, self.m10, 0.0, self.m01, self.m11, 0.0, self.m02, self.m12, 1.0,
        ]
    }

    /// Packs column-major `mat3x3<f32>` with 16-byte WGSL uniform stride (`3 x vec4<f32>`), guarding `f32` overflow.
    pub fn try_to_wgsl_padded_f32(&self) -> Result<[f32; 12], SpatialError> {
        Ok([
            clean_finite_f32(self.m00)?,
            clean_finite_f32(self.m10)?,
            0.0,
            0.0,
            clean_finite_f32(self.m01)?,
            clean_finite_f32(self.m11)?,
            0.0,
            0.0,
            clean_finite_f32(self.m02)?,
            clean_finite_f32(self.m12)?,
            1.0,
            0.0,
        ])
    }
}
