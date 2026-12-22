mod common;

use muejam_text::{
    AtlasSource, CaptionStyle, HEADER_FLOATS, HighlightState, MAX_TEXT_BYTES, QUAD_FLOATS,
    SafeZoneRect, TextAlign, TextEngine, TextError, WordTiming, encode_layout_flat,
};

fn build_engine_with_assets() -> Result<(TextEngine, u32), TextError> {
    let font_bytes = common::build_test_ttf_font();
    let emoji = common::build_test_emoji_atlas();
    let mut engine = TextEngine::new(512, 512)?;
    let fid = engine.register_font(&font_bytes)?;
    engine.register_emoji_atlas(emoji.width, emoji.height, &emoji.rgba, &emoji.entries)?;
    Ok((engine, fid))
}

#[test]
fn safe_zone_clamps_overflow_and_shrinks_oversized_blocks_strictly_inside() {
    let (mut engine, fid) = build_engine_with_assets().expect("valid test assets");
    // Vertical 9:16 Shorts safe zone inset from edges + right/bottom HUD margins.
    let safe = SafeZoneRect::new(80.0, 180.0, 840.0, 1320.0).expect("valid safe");

    // 1. Anchor placed way outside bottom-right corner must clamp back inside safe zone.
    let offscreen_style = CaptionStyle {
        font_id: fid,
        font_size_px: 48.0,
        line_height_mult: 1.2,
        max_line_width_px: 600.0,
        max_chars_per_line: None,
        align: TextAlign::Center,
        anchor_x_px: 1070.0,
        anchor_y_px: 1900.0,
    };
    let clamped = engine
        .layout_caption("HELLO WORLD", &offscreen_style, safe, &[], 0)
        .expect("clamped layout");
    assert_eq!(clamped.fit_scale, 1.0);
    for q in &clamped.quads {
        assert!(q.x_px >= safe.left_px - 1e-3);
        assert!(q.y_px >= safe.top_px - 1e-3);
        assert!(q.x_px + q.width_px <= safe.right_px() + 1e-3);
        assert!(q.y_px + q.height_px <= safe.bottom_px() + 1e-3);
    }

    // 2. Huge single unbreakable word wider than safe zone must uniformly shrink to fit!
    let huge_style = CaptionStyle {
        font_id: fid,
        font_size_px: 200.0,
        line_height_mult: 1.2,
        max_line_width_px: 200.0,
        max_chars_per_line: None,
        align: TextAlign::Left,
        anchor_x_px: 100.0,
        anchor_y_px: 400.0,
    };
    let shrunk = engine
        .layout_caption("SUPERLONGWORD", &huge_style, safe, &[], 0)
        .expect("shrunk layout");
    assert!(shrunk.fit_scale < 1.0);
    for q in &shrunk.quads {
        assert!(q.x_px >= safe.left_px - 1e-2);
        assert!(q.y_px >= safe.top_px - 1e-2);
        assert!(q.x_px + q.width_px <= safe.right_px() + 1e-2);
        assert!(q.y_px + q.height_px <= safe.bottom_px() + 1e-2);
    }
}

#[test]
fn explicit_newlines_and_matched_emoji_vs16_and_kinetic_byte_clusters() {
    let (mut engine, fid) = build_engine_with_assets().expect("valid test assets");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");
    let style = CaptionStyle {
        font_id: fid,
        font_size_px: 48.0,
        line_height_mult: 1.25,
        max_line_width_px: 900.0,
        max_chars_per_line: None,
        align: TextAlign::Left,
        anchor_x_px: 60.0,
        anchor_y_px: 200.0,
    };

    // "FIRE🔥\u{FE0F}\nCUT" -> '🔥' matched & U+FE0F consumed (no stray tofu quad).
    let text = "FIRE🔥\u{FE0F}\nCUT";
    let cut_start = text.find("CUT").expect("CUT byte offset") as u32;
    let timings = [
        WordTiming {
            byte_start: 0,
            byte_end: cut_start - 1,
            start_flicks: 0,
            end_flicks: 705_600_000,
        },
        WordTiming {
            byte_start: cut_start,
            byte_end: text.len() as u32,
            start_flicks: 705_600_000,
            end_flicks: 1_411_200_000,
        },
    ];

    // Playhead at 0.5 s: word 0 ("FIRE🔥") is Active, word 1 ("CUT") is Inactive.
    let res_mid = engine
        .layout_caption(text, &style, safe, &timings, 352_800_000)
        .expect("layout");
    // 4 ('F','I','R','E') + 1 ('🔥', VS16 swallowed) + 3 ('C','U','T') = 8 quads.
    assert_eq!(res_mid.quads.len(), 8);
    assert_eq!(res_mid.quads[4].atlas_source, AtlasSource::EmojiRgba);
    assert_eq!(res_mid.quads[4].highlight_state, HighlightState::Active);
    assert_eq!(res_mid.quads[5].highlight_state, HighlightState::Inactive);
    // Second line ("CUT") sits strictly below first line ("FIRE🔥").
    assert!(res_mid.quads[5].y_px > res_mid.quads[0].y_px + 30.0);

    // Playhead at 1.0 s: word 0 is Spoken, word 1 is Active.
    let res_late = engine
        .layout_caption(text, &style, safe, &timings, 705_600_000)
        .expect("layout late");
    assert_eq!(res_late.quads[0].highlight_state, HighlightState::Spoken);
    assert_eq!(res_late.quads[5].highlight_state, HighlightState::Active);

    // Flat Float32Array ABI matches locked 9-float header + 12-float/quad contract.
    let flat = encode_layout_flat(&res_late, engine.atlas());
    assert_eq!(
        flat.len(),
        HEADER_FLOATS + res_late.quads.len() * QUAD_FLOATS
    );
    assert_eq!(flat[0], res_late.quads.len() as f32);
    assert_eq!(flat[7], engine.atlas().width_px() as f32);
    assert_eq!(flat[8], engine.atlas().height_px() as f32);
}

#[test]
fn rejects_invalid_inputs_atlas_bounds_and_text_cap_without_panicking() {
    assert_eq!(
        SafeZoneRect::new(0.0, 0.0, 0.0, 100.0),
        Err(TextError::InvalidSafeZone)
    );
    assert_eq!(
        SafeZoneRect::new(f32::NAN, 0.0, 100.0, 100.0),
        Err(TextError::InvalidSafeZone)
    );
    assert_eq!(
        TextEngine::new(300, 300).err(),
        Some(TextError::InvalidAtlasDimensions)
    );

    let (mut engine, fid) = build_engine_with_assets().expect("valid test assets");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");
    let bad_style = CaptionStyle {
        font_id: 999,
        font_size_px: 48.0,
        line_height_mult: 1.2,
        max_line_width_px: 800.0,
        max_chars_per_line: None,
        align: TextAlign::Center,
        anchor_x_px: 500.0,
        anchor_y_px: 500.0,
    };
    assert_eq!(
        engine.layout_caption("HI", &bad_style, safe, &[], 0).err(),
        Some(TextError::UnknownFontId { font_id: 999 })
    );

    let oversized_text = "A".repeat(MAX_TEXT_BYTES + 1);
    let ok_style = CaptionStyle {
        font_id: fid,
        ..bad_style
    };
    assert_eq!(
        engine
            .layout_caption(&oversized_text, &ok_style, safe, &[], 0)
            .err(),
        Some(TextError::TextTooLong {
            bytes: MAX_TEXT_BYTES + 1,
            max_bytes: MAX_TEXT_BYTES,
        })
    );

    // Invalid emoji atlas byte length rejected cleanly.
    assert_eq!(
        engine.register_emoji_atlas(32, 32, &[0_u8; 10], &[]),
        Err(TextError::InvalidEmojiAtlas)
    );
}

#[test]
fn rejects_overflowing_safe_zone_int53_wire_bounds_and_prealloc_caps() {
    let (mut engine, fid) = build_engine_with_assets().expect("valid test assets");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");
    let ok_style = CaptionStyle {
        font_id: fid,
        font_size_px: 48.0,
        line_height_mult: 1.2,
        max_line_width_px: 800.0,
        max_chars_per_line: None,
        align: TextAlign::Center,
        anchor_x_px: 500.0,
        anchor_y_px: 500.0,
    };

    // Overflowing SafeZoneRect right_px/bottom_px rejected cleanly.
    assert_eq!(
        SafeZoneRect::new(f32::MAX, 0.0, f32::MAX, 100.0),
        Err(TextError::InvalidSafeZone)
    );

    // Exact int53 wire bounds, MAX_WORD_TIMINGS, and MAX_EMOJI_ENTRIES pre-alloc caps.
    assert_eq!(
        muejam_text::validate_js_int53_flicks(1.5),
        Err(TextError::InvalidStyle)
    );
    assert_eq!(
        muejam_text::validate_js_int53_flicks(1e20),
        Err(TextError::InvalidStyle)
    );
    assert_eq!(
        muejam_text::validate_js_u32(-1.0),
        Err(TextError::InvalidStyle)
    );
    let too_many_timings = vec![
        WordTiming {
            byte_start: 0,
            byte_end: 1,
            start_flicks: 0,
            end_flicks: 1,
        };
        muejam_text::MAX_WORD_TIMINGS + 1
    ];
    assert_eq!(
        engine
            .layout_caption("HI", &ok_style, safe, &too_many_timings, 0)
            .err(),
        Some(TextError::InvalidStyle)
    );
    let too_many_emoji = vec![0_u32; (muejam_text::MAX_EMOJI_ENTRIES + 1) * 5];
    assert_eq!(
        muejam_text::decode_emoji_entries_flat(&too_many_emoji),
        Err(TextError::InvalidEmojiAtlas)
    );
}

#[test]
fn wrapped_multiline_center_and_right_alignment_strips_trailing_whitespace() {
    let (mut engine, fid) = build_engine_with_assets().expect("valid test assets");
    let safe = SafeZoneRect::new(0.0, 0.0, 1080.0, 1920.0).expect("safe");

    // Two identical words ("AA AA") wrapped into 2 lines must align identically on x_px
    // under both Center and Right alignment (no left shift from trailing space on line 0).
    for align in [TextAlign::Center, TextAlign::Right] {
        let style = CaptionStyle {
            font_id: fid,
            font_size_px: 48.0,
            line_height_mult: 1.2,
            max_line_width_px: 70.0,
            max_chars_per_line: None,
            align,
            anchor_x_px: 540.0,
            anchor_y_px: 200.0,
        };
        let res = engine
            .layout_caption("AA AA", &style, safe, &[], 0)
            .expect("wrapped layout");
        assert_eq!(res.quads.len(), 4);
        assert!(
            (res.quads[0].x_px - res.quads[2].x_px).abs() < 1e-3,
            "line 0 x ({}) != line 1 x ({}) for {align:?}",
            res.quads[0].x_px,
            res.quads[2].x_px
        );
    }
}
