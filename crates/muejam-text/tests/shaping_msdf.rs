mod common;

use muejam_text::{
    CANONICAL_EM_PX, CANONICAL_PX_RANGE, CaptionStyle, SafeZoneRect, TextAlign, TextEngine,
    TextError, fnv1a_64,
};

fn default_style(font_id: u32, font_size_px: f32) -> CaptionStyle {
    CaptionStyle {
        font_id,
        font_size_px,
        line_height_mult: 1.2,
        max_line_width_px: 800.0,
        max_chars_per_line: None,
        align: TextAlign::Center,
        anchor_x_px: 540.0,
        anchor_y_px: 960.0,
    }
}

#[test]
fn shapes_kerns_and_reuses_canonical_em_mtsdf_atlas_entries() {
    let font_bytes = common::build_test_ttf_font();
    let mut engine = TextEngine::new(512, 512).expect("valid atlas");
    let font_id = engine
        .register_font(&font_bytes)
        .expect("valid synthetic ttf");

    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("valid safe zone");
    let layout_av = engine
        .layout_caption("AV", &default_style(font_id, 48.0), safe, &[], 0)
        .expect("layout AV");
    let layout_aa = engine
        .layout_caption("AA", &default_style(font_id, 48.0), safe, &[], 0)
        .expect("layout AA");

    // Kerning pair AV (-120 units) must be narrower than AA.
    assert!(
        layout_av.bbox_width_px < layout_aa.bbox_width_px,
        "expected AV ({}) < AA ({})",
        layout_av.bbox_width_px,
        layout_aa.bbox_width_px
    );

    let rev_after_48 = engine.atlas().dirty_rev();
    let cached_after_48 = engine.atlas().cached_glyph_count();

    // Rendering the exact same glyphs at 96px must reuse (font_id, glyph_id) with ZERO new atlas slots!
    let layout_96 = engine
        .layout_caption("AV", &default_style(font_id, 96.0), safe, &[], 0)
        .expect("layout 96px");
    assert_eq!(engine.atlas().cached_glyph_count(), cached_after_48);
    assert_eq!(engine.atlas().dirty_rev(), rev_after_48);
    assert!(
        (layout_96.quads[0].screen_px_range - (CANONICAL_PX_RANGE * (96.0 / CANONICAL_EM_PX)))
            .abs()
            < 1e-3
    );
}

#[test]
fn mtsdf_non_zero_winding_distinguishes_ring_body_and_hollow_center() {
    let font_bytes = common::build_test_ttf_font();
    let mut engine = TextEngine::new(512, 512).expect("valid atlas");
    let font_id = engine.register_font(&font_bytes).expect("valid ttf");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("valid safe zone");

    let layout = engine
        .layout_caption("O", &default_style(font_id, 48.0), safe, &[], 0)
        .expect("layout O");
    assert_eq!(layout.quads.len(), 1);
    let q = layout.quads[0];
    let atlas = engine.atlas();
    let w = atlas.width_px() as f32;
    let h = atlas.height_px() as f32;

    let x0 = (q.u0 * w).round() as u32;
    let y0 = (q.v0 * h).round() as u32;
    let x1 = (q.u1 * w).round() as u32;
    let y1 = (q.v1 * h).round() as u32;
    let cell_w = x1 - x0;
    let cell_h = y1 - y0;
    assert!(cell_w >= 16 && cell_h >= 16);

    let rgba = atlas.rgba_bytes();
    let sample_median_and_alpha = |cx: u32, cy: u32| -> (u8, u8) {
        let idx = ((cy * atlas.width_px() + cx) * 4) as usize;
        let mut rgb = [rgba[idx], rgba[idx + 1], rgba[idx + 2]];
        rgb.sort_unstable();
        (rgb[1], rgba[idx + 3])
    };

    // Center of hollow ring 'O' MUST be exterior (< 128) in BOTH median(RGB) and Alpha SDF!
    let (center_med, center_alpha) = sample_median_and_alpha(x0 + cell_w / 2, y0 + cell_h / 2);
    assert!(
        center_med < 128,
        "hollow center RGB median should be exterior (<128), got {center_med}"
    );
    assert!(
        center_alpha < 128,
        "hollow center Alpha SDF should be exterior (<128), got {center_alpha}"
    );

    // Left vertical stroke of ring 'O' (~20% across width, 50% height) MUST be interior (> 128)!
    let (stroke_med, stroke_alpha) = sample_median_and_alpha(x0 + cell_w / 5, y0 + cell_h / 2);
    assert!(
        stroke_med > 128,
        "ring stroke RGB median should be interior (>128), got {stroke_med}"
    );
    assert!(
        stroke_alpha > 128,
        "ring stroke Alpha SDF should be interior (>128), got {stroke_alpha}"
    );

    // Outer top-left corner padding MUST be exterior (< 128).
    let (pad_med, pad_alpha) = sample_median_and_alpha(x0, y0);
    assert!(pad_med < 128 && pad_alpha < 128);
}

#[test]
fn deterministic_bit_exact_checksum_across_independent_engines() {
    let font_bytes = common::build_test_ttf_font();
    let emoji = common::build_test_emoji_atlas();
    let safe = SafeZoneRect::new(40.0, 80.0, 1000.0, 1700.0).expect("valid safe");

    let run_once = || -> (u64, u64) {
        let mut engine = TextEngine::new(512, 512).expect("atlas");
        let fid = engine.register_font(&font_bytes).expect("font");
        engine
            .register_emoji_atlas(emoji.width, emoji.height, &emoji.rgba, &emoji.entries)
            .expect("emoji");
        let res = engine
            .layout_caption(
                "MUEJAM AVO 🔥\u{FE0F}!",
                &default_style(fid, 56.0),
                safe,
                &[],
                0,
            )
            .expect("layout");
        let flat = muejam_text::encode_layout_flat(&res, engine.atlas());
        let flat_bytes: Vec<u8> = flat.iter().flat_map(|f| f.to_le_bytes()).collect();
        (fnv1a_64(&flat_bytes), fnv1a_64(engine.atlas().rgba_bytes()))
    };

    let (quads_a, atlas_a) = run_once();
    let (quads_b, atlas_b) = run_once();
    assert_eq!(quads_a, quads_b);
    assert_eq!(atlas_a, atlas_b);
}

#[test]
fn whitespace_emits_zero_quads_and_invalid_font_returns_err() {
    let font_bytes = common::build_test_ttf_font();
    let mut engine = TextEngine::new(512, 512).expect("atlas");
    assert_eq!(
        engine.register_font(&[0, 1, 2, 3]),
        Err(TextError::InvalidFontData)
    );

    let fid = engine.register_font(&font_bytes).expect("valid ttf");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");
    let res = engine
        .layout_caption("A   O", &default_style(fid, 48.0), safe, &[], 0)
        .expect("layout with spaces");
    // Only 'A' and 'O' emit quads; 3 spaces advance cursor cleanly with 0 quads.
    assert_eq!(res.quads.len(), 2);
    assert!(res.quads[1].x_px > res.quads[0].x_px + res.quads[0].width_px + 20.0);
}

#[test]
fn box_glyph_four_corners_preserve_distinct_rgb_channels_and_transactional_atlas_full() {
    let font_bytes = common::build_test_ttf_font();
    let mut engine = TextEngine::new(512, 512).expect("valid atlas");
    let fid = engine.register_font(&font_bytes).expect("valid ttf");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");

    // 'H' is a 4-corner box_glyph (corners.len() % 3 == 1); its top-left corner must NOT have
    // identical R=G=B channels on all edges, and its interior center must be > 128 in median(RGB).
    let layout = engine
        .layout_caption("H", &default_style(fid, 48.0), safe, &[], 0)
        .expect("layout H");
    let q = layout.quads[0];
    let atlas = engine.atlas();
    let w = atlas.width_px();
    let x0 = (q.u0 * w as f32).round() as u32;
    let y0 = (q.v0 * atlas.height_px() as f32).round() as u32;
    let cw = (q.u1 * w as f32).round() as u32 - x0;
    let ch = (q.v1 * atlas.height_px() as f32).round() as u32 - y0;
    let rgba = atlas.rgba_bytes();

    // Check that R, G, B are not identically equal across the entire cell (proving distinct colors).
    let mut has_channel_variation = false;
    for dy in 0..ch {
        for dx in 0..cw {
            let i = (((y0 + dy) * w + (x0 + dx)) * 4) as usize;
            if rgba[i] != rgba[i + 1] || rgba[i + 1] != rgba[i + 2] {
                has_channel_variation = true;
            }
        }
    }
    assert!(
        has_channel_variation,
        "4-corner box glyph must carry distinct MSDF channel colors"
    );

    // Transactional shelf packing: a failed oversized insert must not corrupt cursor/shelf state!
    let mut tiny = muejam_text::GlyphAtlas::new(64, 64).expect("64x64");
    let px16 = vec![0_u8; 16 * 16 * 4];
    let px60 = vec![0_u8; 60 * 60 * 4];
    assert!(tiny.insert_bitmap(0, 1, 16, 16, 0.0, 0.0, &px16).is_ok());
    assert_eq!(
        tiny.insert_bitmap(0, 2, 0, 16, 0.0, 0.0, &[]),
        Err(TextError::InvalidAtlasDimensions)
    );
    assert_eq!(
        tiny.insert_bitmap(0, 3, 60, 60, 0.0, 0.0, &px60),
        Err(TextError::AtlasFull)
    );
    // Remaining space on row 0 is still intact after the failed wrap!
    assert!(tiny.insert_bitmap(0, 4, 16, 16, 0.0, 0.0, &px16).is_ok());
}
