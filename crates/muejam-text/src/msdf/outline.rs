use swash::FontRef as SwashFontRef;
use swash::scale::ScaleContext;
use swash::zeno::{Point, Verb};

use crate::types::{CANONICAL_EM_PX, MAX_CONTOURS_PER_GLYPH, MAX_EDGES_PER_GLYPH, TextError};

pub const COLOR_R: u8 = 0b001;
pub const COLOR_G: u8 = 0b010;
pub const COLOR_B: u8 = 0b100;
pub const COLOR_YELLOW: u8 = COLOR_R | COLOR_G;
pub const COLOR_CYAN: u8 = COLOR_G | COLOR_B;
pub const COLOR_MAGENTA: u8 = COLOR_R | COLOR_B;
pub const COLOR_WHITE: u8 = COLOR_R | COLOR_G | COLOR_B;

/// Sine of ~8.1 deg (`sin(3.0 rad)`), matching Chlumsky's default sharp-corner threshold.
const CORNER_CROSS_THRESHOLD: f64 = 0.141_12;
const EPS: f64 = 1e-9;

#[derive(Copy, Clone, Debug)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

impl Vec2 {
    #[must_use]
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    #[must_use]
    pub fn sub(self, rhs: Self) -> Self {
        Self::new(self.x - rhs.x, self.y - rhs.y)
    }

    #[must_use]
    pub fn add(self, rhs: Self) -> Self {
        Self::new(self.x + rhs.x, self.y + rhs.y)
    }

    #[must_use]
    pub fn scale(self, s: f64) -> Self {
        Self::new(self.x * s, self.y * s)
    }

    #[must_use]
    pub fn dot(self, rhs: Self) -> f64 {
        self.x * rhs.x + self.y * rhs.y
    }

    #[must_use]
    pub fn cross(self, rhs: Self) -> f64 {
        self.x * rhs.y - self.y * rhs.x
    }

    #[must_use]
    pub fn len(self) -> f64 {
        self.dot(self).sqrt()
    }

    #[must_use]
    pub fn normalized(self) -> Self {
        let l = self.len();
        if l > EPS {
            self.scale(1.0 / l)
        } else {
            Self::new(0.0, 0.0)
        }
    }
}

#[derive(Copy, Clone, Debug)]
pub enum EdgeGeom {
    Line(Vec2, Vec2),
    Quad(Vec2, Vec2, Vec2),
}

impl EdgeGeom {
    #[must_use]
    pub fn start_dir(self) -> Vec2 {
        match self {
            Self::Line(p0, p1) => p1.sub(p0).normalized(),
            Self::Quad(p0, p1, p2) => {
                let d = p1.sub(p0);
                if d.len() > EPS {
                    d.normalized()
                } else {
                    p2.sub(p0).normalized()
                }
            }
        }
    }

    #[must_use]
    pub fn end_dir(self) -> Vec2 {
        match self {
            Self::Line(p0, p1) => p1.sub(p0).normalized(),
            Self::Quad(p0, p1, p2) => {
                let d = p2.sub(p1);
                if d.len() > EPS {
                    d.normalized()
                } else {
                    p2.sub(p0).normalized()
                }
            }
        }
    }

    fn extend_bounds(self, min_x: &mut f64, min_y: &mut f64, max_x: &mut f64, max_y: &mut f64) {
        let mut include = |p: Vec2| {
            *min_x = min_x.min(p.x);
            *min_y = min_y.min(p.y);
            *max_x = max_x.max(p.x);
            *max_y = max_y.max(p.y);
        };
        match self {
            Self::Line(a, b) => {
                include(a);
                include(b);
            }
            Self::Quad(a, b, c) => {
                include(a);
                include(b);
                include(c);
            }
        }
    }
}

#[derive(Copy, Clone, Debug)]
pub struct ColoredEdge {
    pub geom: EdgeGeom,
    pub color: u8,
}

pub struct GlyphShape {
    pub edges: Vec<ColoredEdge>,
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

fn flip_point(pt: Point) -> Vec2 {
    Vec2::new(f64::from(pt.x), -f64::from(pt.y))
}

fn split_cubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2) -> [(Vec2, Vec2, Vec2, Vec2); 2] {
    let p01 = p0.add(p1).scale(0.5);
    let p12 = p1.add(p2).scale(0.5);
    let p23 = p2.add(p3).scale(0.5);
    let p012 = p01.add(p12).scale(0.5);
    let p123 = p12.add(p23).scale(0.5);
    let mid = p012.add(p123).scale(0.5);
    [(p0, p01, p012, mid), (mid, p123, p23, p3)]
}

/// Fixed 2-level iterative cubic -> 4 quadratics conversion (zero recursion).
fn push_cubic_as_quads(
    p0: Vec2,
    p1: Vec2,
    p2: Vec2,
    p3: Vec2,
    contour: &mut Vec<EdgeGeom>,
) -> Result<(), TextError> {
    let [left, right] = split_cubic(p0, p1, p2, p3);
    let halves = [
        split_cubic(left.0, left.1, left.2, left.3),
        split_cubic(right.0, right.1, right.2, right.3),
    ];
    for pair in halves {
        for (a, b, c, d) in pair {
            if contour.len() >= MAX_EDGES_PER_GLYPH {
                return Err(TextError::GlyphOutlineTooComplex);
            }
            let ctrl = b.scale(3.0).add(c.scale(3.0)).sub(a).sub(d).scale(0.25);
            contour.push(EdgeGeom::Quad(a, ctrl, d));
        }
    }
    Ok(())
}

fn is_sharp_corner(a: Vec2, b: Vec2) -> bool {
    a.dot(b) <= 0.0 || a.cross(b).abs() > CORNER_CROSS_THRESHOLD
}

fn next_corner_color(color: u8) -> u8 {
    match color {
        COLOR_CYAN => COLOR_YELLOW,
        COLOR_YELLOW => COLOR_MAGENTA,
        _ => COLOR_CYAN,
    }
}

fn color_contour(contour: &[EdgeGeom], out: &mut Vec<ColoredEdge>) {
    let n = contour.len();
    if n == 0 {
        return;
    }
    let mut corners = Vec::new();
    for i in 0..n {
        let prev = contour[(i + n - 1) % n];
        let curr = contour[i];
        if is_sharp_corner(prev.end_dir(), curr.start_dir()) {
            corners.push(i);
        }
    }
    if corners.is_empty() || (corners.len() == 1 && n == 1) {
        for &geom in contour {
            out.push(ColoredEdge {
                geom,
                color: COLOR_WHITE,
            });
        }
        return;
    }
    if corners.len() == 1 {
        let cycle = [COLOR_CYAN, COLOR_YELLOW, COLOR_MAGENTA];
        for (i, &geom) in contour.iter().enumerate() {
            out.push(ColoredEdge {
                geom,
                color: cycle[i % cycle.len()],
            });
        }
        return;
    }
    let first = corners[0];
    let mut color = COLOR_MAGENTA;
    let mut corner_seen = 0_usize;
    for step in 0..n {
        let idx = (first + step) % n;
        if step > 0 && corners.contains(&idx) {
            corner_seen += 1;
            let mut next = next_corner_color(color);
            if corner_seen + 1 == corners.len() && next == COLOR_MAGENTA {
                next = next_corner_color(next);
            }
            color = next;
        }
        out.push(ColoredEdge {
            geom: contour[idx],
            color,
        });
    }
}

struct ContourBuilder {
    contours: Vec<Vec<EdgeGeom>>,
    current: Vec<EdgeGeom>,
    start: Vec2,
    pen: Vec2,
    pt_idx: usize,
}

impl ContourBuilder {
    fn new() -> Self {
        let zero = Vec2::new(0.0, 0.0);
        Self {
            contours: Vec::new(),
            current: Vec::new(),
            start: zero,
            pen: zero,
            pt_idx: 0,
        }
    }

    fn next_pt(&mut self, pts: &[Point]) -> Result<Vec2, TextError> {
        let pt = pts
            .get(self.pt_idx)
            .copied()
            .ok_or(TextError::ShapingFailed)?;
        self.pt_idx += 1;
        Ok(flip_point(pt))
    }

    fn push_verb(&mut self, verb: Verb, pts: &[Point]) -> Result<(), TextError> {
        match verb {
            Verb::MoveTo => {
                if !self.current.is_empty() {
                    self.contours.push(std::mem::take(&mut self.current));
                }
                if self.contours.len() >= MAX_CONTOURS_PER_GLYPH {
                    return Err(TextError::GlyphOutlineTooComplex);
                }
                self.start = self.next_pt(pts)?;
                self.pen = self.start;
            }
            Verb::LineTo => {
                let next = self.next_pt(pts)?;
                if next.sub(self.pen).len() > EPS {
                    self.current.push(EdgeGeom::Line(self.pen, next));
                }
                self.pen = next;
            }
            Verb::QuadTo => {
                let c = self.next_pt(pts)?;
                let next = self.next_pt(pts)?;
                if next.sub(self.pen).len() > EPS || c.sub(self.pen).len() > EPS {
                    self.current.push(EdgeGeom::Quad(self.pen, c, next));
                }
                self.pen = next;
            }
            Verb::CurveTo => {
                let c1 = self.next_pt(pts)?;
                let c2 = self.next_pt(pts)?;
                let next = self.next_pt(pts)?;
                push_cubic_as_quads(self.pen, c1, c2, next, &mut self.current)?;
                self.pen = next;
            }
            Verb::Close => {
                if self.start.sub(self.pen).len() > EPS {
                    self.current.push(EdgeGeom::Line(self.pen, self.start));
                }
                self.pen = self.start;
                if !self.current.is_empty() {
                    self.contours.push(std::mem::take(&mut self.current));
                }
            }
        }
        if self.current.len() > MAX_EDGES_PER_GLYPH {
            return Err(TextError::GlyphOutlineTooComplex);
        }
        Ok(())
    }

    fn finish(mut self) -> Result<Option<GlyphShape>, TextError> {
        if !self.current.is_empty() {
            self.contours.push(self.current);
        }
        let mut edges = Vec::new();
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for contour in &self.contours {
            if edges.len().saturating_add(contour.len()) > MAX_EDGES_PER_GLYPH {
                return Err(TextError::GlyphOutlineTooComplex);
            }
            for &g in contour {
                g.extend_bounds(&mut min_x, &mut min_y, &mut max_x, &mut max_y);
            }
            color_contour(contour, &mut edges);
        }
        if edges.is_empty() {
            return Ok(None);
        }
        Ok(Some(GlyphShape {
            edges,
            min_x,
            min_y,
            max_x,
            max_y,
        }))
    }
}

/// Extracts Y-down contours for `glyph_id` at `CANONICAL_EM_PX` via `swash::scale`.
/// Returns `Ok(None)` for zero-outline whitespace glyphs.
pub fn extract_canonical_shape(
    font_ref: SwashFontRef<'_>,
    glyph_id: u16,
) -> Result<Option<GlyphShape>, TextError> {
    let mut ctx = ScaleContext::new();
    let mut scaler = ctx
        .builder(font_ref)
        .size(CANONICAL_EM_PX)
        .hint(false)
        .build();
    let Some(outline) = scaler.scale_outline(glyph_id) else {
        return Ok(None);
    };
    if outline.verbs().is_empty() {
        return Ok(None);
    }
    let mut builder = ContourBuilder::new();
    for &verb in outline.verbs() {
        builder.push_verb(verb, outline.points())?;
    }
    builder.finish()
}
