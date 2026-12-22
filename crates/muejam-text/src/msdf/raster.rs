use super::outline::{COLOR_B, COLOR_G, COLOR_R, EdgeGeom, GlyphShape, Vec2};
use crate::types::CANONICAL_PX_RANGE;

const EPS: f64 = 1e-10;

#[derive(Copy, Clone, Debug)]
struct EdgeDistance {
    dist: f64,
    pseudo_signed: f64,
    ortho: f64,
}

impl EdgeDistance {
    const MAX: Self = Self {
        dist: f64::MAX,
        pseudo_signed: f64::MAX,
        ortho: 0.0,
    };

    fn is_closer_than(self, other: Self) -> bool {
        let diff = self.dist - other.dist;
        if diff.abs() > 1e-7 {
            diff < 0.0
        } else {
            self.ortho > other.ortho
        }
    }
}

fn solve_cubic_unit_roots(a: f64, b: f64, c: f64, d: f64) -> ([f64; 3], usize) {
    let mut out = [0.0; 3];
    if a.abs() < EPS {
        if b.abs() < EPS {
            if c.abs() < EPS {
                return (out, 0);
            }
            out[0] = -d / c;
            return (out, 1);
        }
        let disc = c * c - 4.0 * b * d;
        if disc < 0.0 {
            return (out, 0);
        }
        let s = disc.sqrt();
        out[0] = (-c - s) / (2.0 * b);
        out[1] = (-c + s) / (2.0 * b);
        return (out, 2);
    }
    let bn = b / a;
    let cn = c / a;
    let dn = d / a;
    let q = (bn * bn - 3.0 * cn) / 9.0;
    let r = (2.0 * bn * bn * bn - 9.0 * bn * cn + 27.0 * dn) / 54.0;
    let q3 = q * q * q;
    let r2 = r * r;
    let shift = bn / 3.0;
    if r2 < q3 {
        let q_sqrt = q.sqrt();
        let arg = (r / q3.sqrt()).clamp(-1.0, 1.0);
        let theta = arg.acos();
        let two_pi = std::f64::consts::TAU;
        out[0] = -2.0 * q_sqrt * (theta / 3.0).cos() - shift;
        out[1] = -2.0 * q_sqrt * ((theta + two_pi) / 3.0).cos() - shift;
        out[2] = -2.0 * q_sqrt * ((theta - two_pi) / 3.0).cos() - shift;
        (out, 3)
    } else {
        let s = -(r.signum()) * (r.abs() + (r2 - q3).sqrt()).cbrt();
        let t = if s.abs() > EPS { q / s } else { 0.0 };
        out[0] = (s + t) - shift;
        (out, 1)
    }
}

fn eval_line_distance(p: Vec2, p0: Vec2, p1: Vec2) -> EdgeDistance {
    let ab = p1.sub(p0);
    let len_sq = ab.dot(ab);
    if len_sq <= EPS {
        let d = p.sub(p0).len();
        return EdgeDistance {
            dist: d,
            pseudo_signed: -d,
            ortho: 0.0,
        };
    }
    let ap = p.sub(p0);
    let t_unclamped = ap.dot(ab) / len_sq;
    let t = t_unclamped.clamp(0.0, 1.0);
    let closest = p0.add(ab.scale(t));
    let diff = p.sub(closest);
    let dist = diff.len();
    let dir = ab.normalized();
    let sign = if ab.cross(diff) >= 0.0 { 1.0 } else { -1.0 };
    let ortho = if dist > EPS {
        dir.cross(diff.scale(1.0 / dist)).abs()
    } else {
        1.0
    };
    let pseudo_signed = if t_unclamped > 0.0 && t_unclamped < 1.0 {
        sign * dist
    } else {
        dir.cross(ap)
    };
    EdgeDistance {
        dist,
        pseudo_signed,
        ortho,
    }
}

fn eval_quad_distance(p: Vec2, p0: Vec2, p1: Vec2, p2: Vec2) -> EdgeDistance {
    let qa = p0.sub(p);
    let ab = p1.sub(p0);
    let br = p2.sub(p1).sub(ab);
    if br.dot(br) <= EPS {
        return eval_line_distance(p, p0, p2);
    }
    let (roots, count) = solve_cubic_unit_roots(
        br.dot(br),
        3.0 * ab.dot(br),
        2.0 * ab.dot(ab) + qa.dot(br),
        qa.dot(ab),
    );
    let mut best_t = 0.0_f64;
    let mut best_dist = p.sub(p0).len();
    let end_dist = p.sub(p2).len();
    if end_dist < best_dist {
        best_dist = end_dist;
        best_t = 1.0;
    }
    for &root in roots.iter().take(count) {
        if root > 0.0 && root < 1.0 {
            let pt = p0.add(ab.scale(2.0 * root)).add(br.scale(root * root));
            let d = p.sub(pt).len();
            if d < best_dist {
                best_dist = d;
                best_t = root;
            }
        }
    }
    let closest = p0
        .add(ab.scale(2.0 * best_t))
        .add(br.scale(best_t * best_t));
    let diff = p.sub(closest);
    let raw_tan = ab.add(br.scale(best_t));
    let tan = if raw_tan.len() > EPS {
        raw_tan.normalized()
    } else {
        p2.sub(p0).normalized()
    };
    let sign = if tan.cross(diff) >= 0.0 { 1.0 } else { -1.0 };
    let ortho = if best_dist > EPS {
        tan.cross(diff.scale(1.0 / best_dist)).abs()
    } else {
        1.0
    };
    let pseudo_signed = if best_t > 0.0 && best_t < 1.0 {
        sign * best_dist
    } else {
        tan.cross(diff)
    };
    EdgeDistance {
        dist: best_dist,
        pseudo_signed,
        ortho,
    }
}

fn line_winding_delta(p: Vec2, a: Vec2, b: Vec2) -> i32 {
    if a.y <= p.y && b.y > p.y {
        let x_hit = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y);
        if x_hit > p.x { 1 } else { 0 }
    } else if b.y <= p.y && a.y > p.y {
        let x_hit = b.x + (p.y - b.y) * (a.x - b.x) / (a.y - b.y);
        if x_hit > p.x { -1 } else { 0 }
    } else {
        0
    }
}

fn monotone_quad_winding(p: Vec2, a: Vec2, b: Vec2, c: Vec2) -> i32 {
    let dir = if a.y <= p.y && c.y > p.y {
        1
    } else if c.y <= p.y && a.y > p.y {
        -1
    } else {
        return 0;
    };
    let qa = a.y - 2.0 * b.y + c.y;
    let qb = 2.0 * (b.y - a.y);
    let qc = a.y - p.y;
    let t = if qa.abs() < EPS {
        if qb.abs() < EPS {
            return 0;
        }
        (-qc / qb).clamp(0.0, 1.0)
    } else {
        let disc = (qb * qb - 4.0 * qa * qc).max(0.0).sqrt();
        let t0 = (-qb + disc) / (2.0 * qa);
        let t1 = (-qb - disc) / (2.0 * qa);
        let dist_unit = |t: f64| {
            if t < 0.0 {
                -t
            } else if t > 1.0 {
                t - 1.0
            } else {
                0.0
            }
        };
        if dist_unit(t0) <= dist_unit(t1) {
            t0.clamp(0.0, 1.0)
        } else {
            t1.clamp(0.0, 1.0)
        }
    };
    let inv = 1.0 - t;
    let x_hit = inv * inv * a.x + 2.0 * inv * t * b.x + t * t * c.x;
    if x_hit > p.x { dir } else { 0 }
}

fn quad_winding_delta(p: Vec2, p0: Vec2, p1: Vec2, p2: Vec2) -> i32 {
    let denom = p0.y - 2.0 * p1.y + p2.y;
    if denom.abs() > EPS {
        let t_ext = (p0.y - p1.y) / denom;
        if t_ext > 0.0 && t_ext < 1.0 {
            let m0 = p0.add(p1.sub(p0).scale(t_ext));
            let m1 = p1.add(p2.sub(p1).scale(t_ext));
            let mid = m0.add(m1.sub(m0).scale(t_ext));
            return monotone_quad_winding(p, p0, m0, mid) + monotone_quad_winding(p, mid, m1, p2);
        }
    }
    monotone_quad_winding(p, p0, p1, p2)
}

fn median3(a: f64, b: f64, c: f64) -> f64 {
    a.min(b).max(a.max(b).min(c))
}

fn encode_dist_u8(signed_dist_px: f64) -> u8 {
    let norm = (signed_dist_px / f64::from(CANONICAL_PX_RANGE) + 0.5).clamp(0.0, 1.0);
    (norm * 255.0 + 0.5) as u8
}

/// Evaluates one pixel `(px, py)` into `[R, G, B, A]` MTSDF (`> 128` = interior).
fn sample_pixel_mtsdf(shape: &GlyphShape, p: Vec2) -> [u8; 4] {
    let mut best_r = EdgeDistance::MAX;
    let mut best_g = EdgeDistance::MAX;
    let mut best_b = EdgeDistance::MAX;
    let mut min_euclid = f64::MAX;
    let mut winding = 0_i32;

    for edge in &shape.edges {
        let (ed, w_delta) = match edge.geom {
            EdgeGeom::Line(a, b) => (eval_line_distance(p, a, b), line_winding_delta(p, a, b)),
            EdgeGeom::Quad(a, b, c) => (
                eval_quad_distance(p, a, b, c),
                quad_winding_delta(p, a, b, c),
            ),
        };
        winding += w_delta;
        if ed.dist < min_euclid {
            min_euclid = ed.dist;
        }
        if (edge.color & COLOR_R) != 0 && ed.is_closer_than(best_r) {
            best_r = ed;
        }
        if (edge.color & COLOR_G) != 0 && ed.is_closer_than(best_g) {
            best_g = ed;
        }
        if (edge.color & COLOR_B) != 0 && ed.is_closer_than(best_b) {
            best_b = ed;
        }
    }

    let is_inside = winding != 0;
    let mut r = best_r.pseudo_signed;
    let mut g = best_g.pseudo_signed;
    let mut b = best_b.pseudo_signed;
    let med = median3(r, g, b);
    // Reconcile channel polarity strictly against exact non-zero winding rule.
    if (med > 0.0) != is_inside {
        r = -r;
        g = -g;
        b = -b;
    }
    let true_sdf = if is_inside { min_euclid } else { -min_euclid };
    [
        encode_dist_u8(r),
        encode_dist_u8(g),
        encode_dist_u8(b),
        encode_dist_u8(true_sdf),
    ]
}

/// Rasterizes a canonical-EM `GlyphShape` into a Y-down `RGBA8` MTSDF bitmap.
#[must_use]
pub fn rasterize_shape_rgba(
    shape: &GlyphShape,
    origin_x: f64,
    origin_y: f64,
    cell_w: u32,
    cell_h: u32,
) -> Vec<u8> {
    let mut out = vec![0_u8; (cell_w as usize) * (cell_h as usize) * 4];
    for row in 0..cell_h {
        let py = origin_y + f64::from(row) + 0.5;
        for col in 0..cell_w {
            let px = origin_x + f64::from(col) + 0.5;
            let rgba = sample_pixel_mtsdf(shape, Vec2::new(px, py));
            let off = ((row as usize) * (cell_w as usize) + (col as usize)) * 4;
            if let Some(dst) = out.get_mut(off..off + 4) {
                dst.copy_from_slice(&rgba);
            }
        }
    }
    out
}
