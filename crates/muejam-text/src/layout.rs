use crate::atlas::{EmojiAtlas, GlyphAtlas, GlyphAtlasEntry};
use crate::msdf::rasterize_glyph_mtsdf;
use crate::runs::{TextRun, segment_runs};
use crate::shaper::{FontEntry, shape_text_run};
use crate::types::{
    AtlasSource, CANONICAL_EM_PX, CANONICAL_PX_RANGE, CaptionQuad, CaptionStyle, HighlightState,
    LayoutResult, MAX_GLYPHS, MAX_TEXT_BYTES, MAX_WORD_TIMINGS, SafeZoneRect, TextAlign, TextError,
    WordTiming,
};
use crate::wrap::{LayoutAtom, WrappedLine, wrap_paragraphs};

/// Bundled parameters for `layout_caption_block` keeping argument count concise.
pub struct LayoutRequest<'a> {
    pub text: &'a str,
    pub style: &'a CaptionStyle,
    pub safe_zone: SafeZoneRect,
    pub timings: &'a [WordTiming],
    pub playhead_flicks: i64,
}

fn ensure_cached_glyph(
    font_id: u32,
    font: &FontEntry,
    glyph_id: u16,
    atlas: &mut GlyphAtlas,
) -> Result<GlyphAtlasEntry, TextError> {
    if let Some(entry) = atlas.get(font_id, glyph_id) {
        return Ok(entry);
    }
    match rasterize_glyph_mtsdf(font.swash_ref(), glyph_id)? {
        None => Ok(atlas.insert_empty(font_id, glyph_id)),
        Some(bmp) => atlas.insert_bitmap(
            font_id,
            glyph_id,
            bmp.cell_w,
            bmp.cell_h,
            bmp.padded_origin_x_px,
            bmp.padded_origin_y_px,
            &bmp.rgba,
        ),
    }
}

fn check_glyph_cap(total_atoms: &mut usize) -> Result<(), TextError> {
    *total_atoms += 1;
    if *total_atoms > MAX_GLYPHS {
        return Err(TextError::GlyphLimitExceeded {
            count: *total_atoms,
            max_glyphs: MAX_GLYPHS,
        });
    }
    Ok(())
}

fn push_glyph_atoms(
    slice: &str,
    byte_start: u32,
    style: &CaptionStyle,
    font: &FontEntry,
    atlas: &mut GlyphAtlas,
    total_atoms: &mut usize,
    para: &mut Vec<LayoutAtom>,
) -> Result<(), TextError> {
    let mut shaped = Vec::new();
    shape_text_run(font, slice, byte_start, style.font_size_px, &mut shaped)?;
    for g in &shaped {
        check_glyph_cap(total_atoms)?;
        let entry = ensure_cached_glyph(style.font_id, font, g.glyph_id, atlas)?;
        para.push(LayoutAtom::Glyph {
            entry,
            x_advance_px: g.x_advance_px,
            x_offset_px: g.x_offset_px,
            y_offset_px: g.y_offset_px,
            cluster: g.cluster,
        });
    }
    Ok(())
}

fn collect_atoms_by_paragraph(
    text: &str,
    style: &CaptionStyle,
    font: &FontEntry,
    atlas: &mut GlyphAtlas,
    emoji_atlas: Option<&EmojiAtlas>,
) -> Result<Vec<Vec<LayoutAtom>>, TextError> {
    let runs = segment_runs(text, emoji_atlas);
    let mut paragraphs: Vec<Vec<LayoutAtom>> = vec![Vec::new()];
    let mut total_atoms = 0_usize;

    for run in runs {
        match run {
            TextRun::Newline { .. } => paragraphs.push(Vec::new()),
            TextRun::Emoji {
                codepoint,
                byte_start,
            } => {
                if let (Some(uv), Some(para)) = (
                    emoji_atlas.and_then(|a| a.get(codepoint)),
                    paragraphs.last_mut(),
                ) {
                    check_glyph_cap(&mut total_atoms)?;
                    para.push(LayoutAtom::Emoji {
                        u0: uv.u0,
                        v0: uv.v0,
                        u1: uv.u1,
                        v1: uv.v1,
                        advance_px: style.font_size_px * uv.aspect,
                        cluster: byte_start,
                    });
                }
            }
            TextRun::Text {
                text: slice,
                byte_start,
            } => {
                if let Some(para) = paragraphs.last_mut() {
                    push_glyph_atoms(
                        slice,
                        byte_start,
                        style,
                        font,
                        atlas,
                        &mut total_atoms,
                        para,
                    )?;
                }
            }
        }
    }
    Ok(paragraphs)
}

fn resolve_highlight(cluster: u32, timings: &[WordTiming], playhead_flicks: i64) -> HighlightState {
    for wt in timings {
        if cluster >= wt.byte_start && cluster < wt.byte_end {
            if playhead_flicks >= wt.end_flicks {
                return HighlightState::Spoken;
            }
            if playhead_flicks >= wt.start_flicks {
                return HighlightState::Active;
            }
            return HighlightState::Inactive;
        }
    }
    HighlightState::Inactive
}

struct QuadEmitCtx<'a> {
    canonical_scale: f32,
    base_px_range: f32,
    ascent_px: f32,
    emoji_h_px: f32,
    timings: &'a [WordTiming],
    playhead_flicks: i64,
}

fn emit_atom_quad(
    atom: LayoutAtom,
    pen_x: &mut f32,
    baseline_y: f32,
    ctx: &QuadEmitCtx<'_>,
    quads: &mut Vec<CaptionQuad>,
) {
    match atom {
        LayoutAtom::Glyph {
            entry,
            x_advance_px,
            x_offset_px,
            y_offset_px,
            cluster,
        } => {
            if !entry.is_empty {
                let x_px = *pen_x + x_offset_px + entry.padded_origin_x_px * ctx.canonical_scale;
                let y_px =
                    baseline_y - y_offset_px + entry.padded_origin_y_px * ctx.canonical_scale;
                quads.push(CaptionQuad {
                    x_px,
                    y_px,
                    width_px: entry.padded_width_px * ctx.canonical_scale,
                    height_px: entry.padded_height_px * ctx.canonical_scale,
                    u0: entry.u0,
                    v0: entry.v0,
                    u1: entry.u1,
                    v1: entry.v1,
                    atlas_source: AtlasSource::MsdfGlyph,
                    highlight_state: resolve_highlight(cluster, ctx.timings, ctx.playhead_flicks),
                    screen_px_range: ctx.base_px_range,
                    cluster,
                });
            }
            *pen_x += x_advance_px;
        }
        LayoutAtom::Emoji {
            u0,
            v0,
            u1,
            v1,
            advance_px,
            cluster,
        } => {
            quads.push(CaptionQuad {
                x_px: *pen_x,
                y_px: baseline_y - ctx.ascent_px,
                width_px: advance_px,
                height_px: ctx.emoji_h_px,
                u0,
                v0,
                u1,
                v1,
                atlas_source: AtlasSource::EmojiRgba,
                highlight_state: resolve_highlight(cluster, ctx.timings, ctx.playhead_flicks),
                screen_px_range: 1.0,
                cluster,
            });
            *pen_x += advance_px;
        }
    }
}

fn build_unclamped_quads(
    lines: &[WrappedLine],
    style: &CaptionStyle,
    font: &FontEntry,
    timings: &[WordTiming],
    playhead_flicks: i64,
) -> Vec<CaptionQuad> {
    let canonical_scale = style.font_size_px / CANONICAL_EM_PX;
    let ascent_px = font.ascent_px(style.font_size_px);
    let ctx = QuadEmitCtx {
        canonical_scale,
        base_px_range: CANONICAL_PX_RANGE * canonical_scale,
        ascent_px,
        emoji_h_px: ascent_px + font.descent_px(style.font_size_px),
        timings,
        playhead_flicks,
    };
    let line_step_px = style.font_size_px * style.line_height_mult;
    let mut quads = Vec::new();

    for (line_idx, line) in lines.iter().enumerate() {
        let mut pen_x = match style.align {
            TextAlign::Left => style.anchor_x_px,
            TextAlign::Center => style.anchor_x_px - line.width_px * 0.5,
            TextAlign::Right => style.anchor_x_px - line.width_px,
        };
        let baseline_y = style.anchor_y_px + ascent_px + (line_idx as f32) * line_step_px;
        for &atom in &line.atoms {
            emit_atom_quad(atom, &mut pen_x, baseline_y, &ctx, &mut quads);
        }
    }
    quads
}

fn clamp_quads_to_safe_zone(mut quads: Vec<CaptionQuad>, safe_zone: SafeZoneRect) -> LayoutResult {
    if quads.is_empty() {
        return LayoutResult {
            quads,
            bbox_x_px: safe_zone.left_px,
            bbox_y_px: safe_zone.top_px,
            bbox_width_px: 0.0,
            bbox_height_px: 0.0,
            fit_scale: 1.0,
        };
    }

    let (mut min_x, mut min_y, mut max_x, mut max_y) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for q in &quads {
        min_x = min_x.min(q.x_px);
        min_y = min_y.min(q.y_px);
        max_x = max_x.max(q.x_px + q.width_px);
        max_y = max_y.max(q.y_px + q.height_px);
    }

    let raw_w = (max_x - min_x).max(0.0);
    let raw_h = (max_y - min_y).max(0.0);
    let scale_x = if raw_w > safe_zone.width_px {
        safe_zone.width_px / raw_w
    } else {
        1.0
    };
    let scale_y = if raw_h > safe_zone.height_px {
        safe_zone.height_px / raw_h
    } else {
        1.0
    };
    let fit_scale = scale_x.min(scale_y);

    let scaled_w = raw_w * fit_scale;
    let scaled_h = raw_h * fit_scale;
    let target_x = min_x
        .max(safe_zone.left_px)
        .min((safe_zone.right_px() - scaled_w).max(safe_zone.left_px));
    let target_y = min_y
        .max(safe_zone.top_px)
        .min((safe_zone.bottom_px() - scaled_h).max(safe_zone.top_px));

    for q in &mut quads {
        q.x_px = target_x + (q.x_px - min_x) * fit_scale;
        q.y_px = target_y + (q.y_px - min_y) * fit_scale;
        q.width_px *= fit_scale;
        q.height_px *= fit_scale;
        if q.atlas_source == AtlasSource::MsdfGlyph {
            q.screen_px_range *= fit_scale;
        }
    }

    LayoutResult {
        quads,
        bbox_x_px: target_x,
        bbox_y_px: target_y,
        bbox_width_px: scaled_w,
        bbox_height_px: scaled_h,
        fit_scale,
    }
}

/// Runs full deterministic caption shaping, wrapping, MTSDF caching, and safe-zone clamping.
pub fn layout_caption_block(
    req: &LayoutRequest<'_>,
    font: &FontEntry,
    atlas: &mut GlyphAtlas,
    emoji_atlas: Option<&EmojiAtlas>,
) -> Result<LayoutResult, TextError> {
    if req.text.len() > MAX_TEXT_BYTES {
        return Err(TextError::TextTooLong {
            bytes: req.text.len(),
            max_bytes: MAX_TEXT_BYTES,
        });
    }
    if req.timings.len() > MAX_WORD_TIMINGS {
        return Err(TextError::InvalidStyle);
    }
    req.style.validate()?;
    let paragraphs = collect_atoms_by_paragraph(req.text, req.style, font, atlas, emoji_atlas)?;
    let lines = wrap_paragraphs(&paragraphs, req.style);
    let quads = build_unclamped_quads(&lines, req.style, font, req.timings, req.playhead_flicks);
    Ok(clamp_quads_to_safe_zone(quads, req.safe_zone))
}
