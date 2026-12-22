use std::collections::BTreeMap;

use muejam_text::EmojiEntry;

/// Synthetic glyph point in TrueType Y-up font units (`units_per_em = 1000`).
#[derive(Copy, Clone)]
struct Pt {
    x: i16,
    y: i16,
    on_curve: bool,
}

const fn pt(x: i16, y: i16, on_curve: bool) -> Pt {
    Pt { x, y, on_curve }
}

pub struct TestEmojiAtlas {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub entries: Vec<EmojiEntry>,
}

fn push_u16(buf: &mut Vec<u8>, v: u16) {
    buf.extend_from_slice(&v.to_be_bytes());
}
fn push_i16(buf: &mut Vec<u8>, v: i16) {
    buf.extend_from_slice(&v.to_be_bytes());
}
fn push_u32(buf: &mut Vec<u8>, v: u32) {
    buf.extend_from_slice(&v.to_be_bytes());
}

fn encode_simple_glyph(contours: &[&[Pt]]) -> Vec<u8> {
    if contours.is_empty() {
        return Vec::new();
    }
    let mut x_min = i16::MAX;
    let mut y_min = i16::MAX;
    let mut x_max = i16::MIN;
    let mut y_max = i16::MIN;
    let mut all_pts = Vec::new();
    let mut end_pts = Vec::with_capacity(contours.len());
    for contour in contours {
        for &pt in *contour {
            x_min = x_min.min(pt.x);
            y_min = y_min.min(pt.y);
            x_max = x_max.max(pt.x);
            y_max = y_max.max(pt.y);
            all_pts.push(pt);
        }
        end_pts.push((all_pts.len() - 1) as u16);
    }
    let mut out = Vec::new();
    push_i16(&mut out, contours.len() as i16);
    push_i16(&mut out, x_min);
    push_i16(&mut out, y_min);
    push_i16(&mut out, x_max);
    push_i16(&mut out, y_max);
    for end in end_pts {
        push_u16(&mut out, end);
    }
    push_u16(&mut out, 0); // instructionLength
    for pt in &all_pts {
        out.push(if pt.on_curve { 0x01 } else { 0x00 });
    }
    let mut prev_x = 0_i16;
    for pt in &all_pts {
        push_i16(&mut out, pt.x.wrapping_sub(prev_x));
        prev_x = pt.x;
    }
    let mut prev_y = 0_i16;
    for pt in &all_pts {
        push_i16(&mut out, pt.y.wrapping_sub(prev_y));
        prev_y = pt.y;
    }
    while out.len() % 4 != 0 {
        out.push(0);
    }
    out
}

fn box_glyph() -> Vec<u8> {
    let outer = [
        pt(50, 0, true),
        pt(50, 700, true),
        pt(550, 700, true),
        pt(550, 0, true),
    ];
    encode_simple_glyph(&[&outer])
}

fn triangle_glyph() -> Vec<u8> {
    let tri = [pt(50, 0, true), pt(300, 700, true), pt(550, 0, true)];
    encode_simple_glyph(&[&tri])
}

/// Hollow curved ring (`O`): CW outer quadratic contour + CCW inner quadratic hole.
fn ring_glyph() -> Vec<u8> {
    let outer = [
        pt(300, 0, true),
        pt(50, 0, false),
        pt(50, 350, true),
        pt(50, 700, false),
        pt(300, 700, true),
        pt(550, 700, false),
        pt(550, 350, true),
        pt(550, 0, false),
    ];
    let hole = [
        pt(300, 150, true),
        pt(430, 150, false),
        pt(430, 350, true),
        pt(430, 550, false),
        pt(300, 550, true),
        pt(170, 550, false),
        pt(170, 350, true),
        pt(170, 150, false),
    ];
    encode_simple_glyph(&[&outer, &hole])
}

fn build_cmap_format4(first_char: u16, last_char: u16) -> Vec<u8> {
    // Maps codepoint c in [first_char..=last_char] -> gid = (c - first_char) + 1.
    let id_delta = (1_i32 - i32::from(first_char)) as i16;
    let mut sub = Vec::new();
    push_u16(&mut sub, 4); // format
    push_u16(&mut sub, 32); // length
    push_u16(&mut sub, 0); // language
    push_u16(&mut sub, 4); // segCountX2 (2 segments: range + 0xFFFF)
    push_u16(&mut sub, 4); // searchRange
    push_u16(&mut sub, 1); // entrySelector
    push_u16(&mut sub, 0); // rangeShift
    push_u16(&mut sub, last_char);
    push_u16(&mut sub, 0xFFFF);
    push_u16(&mut sub, 0); // reservedPad
    push_u16(&mut sub, first_char);
    push_u16(&mut sub, 0xFFFF);
    push_i16(&mut sub, id_delta);
    push_i16(&mut sub, 1);
    push_u16(&mut sub, 0);
    push_u16(&mut sub, 0);

    let mut cmap = Vec::new();
    push_u16(&mut cmap, 0); // version
    push_u16(&mut cmap, 1); // numTables
    push_u16(&mut cmap, 3); // platformID: Windows
    push_u16(&mut cmap, 1); // encodingID: Unicode BMP
    push_u32(&mut cmap, 12); // offset
    cmap.extend_from_slice(&sub);
    cmap
}

fn build_kern_table(left_gid: u16, right_gid: u16, value: i16) -> Vec<u8> {
    let mut out = Vec::new();
    push_u16(&mut out, 0); // version
    push_u16(&mut out, 1); // nTables
    push_u16(&mut out, 0); // subtable version
    push_u16(&mut out, 20); // subtable length
    push_u16(&mut out, 1); // coverage: horizontal format 0
    push_u16(&mut out, 1); // nPairs
    push_u16(&mut out, 6); // searchRange
    push_u16(&mut out, 0); // entrySelector
    push_u16(&mut out, 0); // rangeShift
    push_u16(&mut out, left_gid);
    push_u16(&mut out, right_gid);
    push_i16(&mut out, value);
    out
}

fn build_fixed_tables(num_glyphs: u16) -> BTreeMap<[u8; 4], Vec<u8>> {
    let mut head = vec![0_u8; 54];
    head[0..4].copy_from_slice(&0x0001_0000_u32.to_be_bytes());
    head[12..16].copy_from_slice(&0x5F0F_3CF5_u32.to_be_bytes());
    head[18..20].copy_from_slice(&1000_u16.to_be_bytes()); // unitsPerEm
    head[36..38].copy_from_slice(&50_i16.to_be_bytes());
    head[40..42].copy_from_slice(&550_i16.to_be_bytes());
    head[42..44].copy_from_slice(&700_i16.to_be_bytes());
    head[50..52].copy_from_slice(&1_i16.to_be_bytes()); // long loca

    let mut hhea = vec![0_u8; 36];
    hhea[0..4].copy_from_slice(&0x0001_0000_u32.to_be_bytes());
    hhea[4..6].copy_from_slice(&800_i16.to_be_bytes()); // ascender
    hhea[6..8].copy_from_slice(&(-200_i16).to_be_bytes()); // descender
    hhea[8..10].copy_from_slice(&200_i16.to_be_bytes()); // lineGap
    hhea[10..12].copy_from_slice(&600_u16.to_be_bytes()); // advanceWidthMax
    hhea[34..36].copy_from_slice(&num_glyphs.to_be_bytes());

    let mut maxp = vec![0_u8; 32];
    maxp[0..4].copy_from_slice(&0x0001_0000_u32.to_be_bytes());
    maxp[4..6].copy_from_slice(&num_glyphs.to_be_bytes());
    maxp[6..8].copy_from_slice(&16_u16.to_be_bytes());
    maxp[8..10].copy_from_slice(&2_u16.to_be_bytes());

    let mut os2 = vec![0_u8; 96];
    os2[0..2].copy_from_slice(&4_u16.to_be_bytes());
    os2[2..4].copy_from_slice(&600_i16.to_be_bytes());
    os2[4..6].copy_from_slice(&400_u16.to_be_bytes());
    os2[6..8].copy_from_slice(&5_u16.to_be_bytes());
    os2[68..70].copy_from_slice(&800_i16.to_be_bytes());
    os2[70..72].copy_from_slice(&(-200_i16).to_be_bytes());
    os2[72..74].copy_from_slice(&200_i16.to_be_bytes());
    os2[74..76].copy_from_slice(&800_u16.to_be_bytes());
    os2[76..78].copy_from_slice(&200_u16.to_be_bytes());

    let mut post = vec![0_u8; 32];
    post[0..4].copy_from_slice(&0x0003_0000_u32.to_be_bytes());

    let name = vec![0, 0, 0, 0, 0, 6];
    let mut tables = BTreeMap::new();
    tables.insert(*b"OS/2", os2);
    tables.insert(*b"head", head);
    tables.insert(*b"hhea", hhea);
    tables.insert(*b"maxp", maxp);
    tables.insert(*b"name", name);
    tables.insert(*b"post", post);
    tables
}

fn table_checksum(data: &[u8]) -> u32 {
    let mut sum = 0_u32;
    for chunk in data.chunks(4) {
        let mut word = [0_u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        sum = sum.wrapping_add(u32::from_be_bytes(word));
    }
    sum
}

/// Builds a valid minimal TrueType SFNT font covering ASCII `0x20..=0x7E` with:
/// - empty space glyph (`' '`, gid 1, advance 300)
/// - sharp triangle (`'A'`, gid 34), hollow quadratic ring (`'O'`, gid 48), box default
/// - real `kern` pair `'A' + 'V'` (`-120` font units)
pub fn build_test_ttf_font() -> Vec<u8> {
    let first_char = 0x20_u16;
    let last_char = 0x7E_u16;
    let num_glyphs = (last_char - first_char) + 2; // gid 0 = .notdef, gid 1..=95 = ASCII

    let mut glyf = Vec::new();
    let mut loca = Vec::new();
    let mut hmtx = Vec::new();
    for gid in 0..num_glyphs {
        push_u32(&mut loca, glyf.len() as u32);
        let ch = if gid == 0 {
            None
        } else {
            char::from_u32(u32::from(first_char + gid - 1))
        };
        let (bytes, adv, lsb): (Vec<u8>, u16, i16) = match ch {
            Some(' ') => (Vec::new(), 300, 0),
            Some('A') => (triangle_glyph(), 600, 50),
            Some('O') => (ring_glyph(), 600, 50),
            _ => (box_glyph(), 600, 50),
        };
        glyf.extend_from_slice(&bytes);
        push_u16(&mut hmtx, adv);
        push_i16(&mut hmtx, lsb);
    }
    push_u32(&mut loca, glyf.len() as u32);

    let gid_a = (u16::from(b'A') - first_char) + 1;
    let gid_v = (u16::from(b'V') - first_char) + 1;
    let mut tables = build_fixed_tables(num_glyphs);
    tables.insert(*b"cmap", build_cmap_format4(first_char, last_char));
    tables.insert(*b"glyf", glyf);
    tables.insert(*b"hmtx", hmtx);
    tables.insert(*b"kern", build_kern_table(gid_a, gid_v, -120));
    tables.insert(*b"loca", loca);

    let num_tables = tables.len() as u16;
    let mut sfnt = Vec::new();
    push_u32(&mut sfnt, 0x0001_0000);
    push_u16(&mut sfnt, num_tables);
    push_u16(&mut sfnt, 128);
    push_u16(&mut sfnt, 3);
    push_u16(&mut sfnt, num_tables * 16 - 128);

    let mut offset = 12 + usize::from(num_tables) * 16;
    for (tag, data) in &tables {
        sfnt.extend_from_slice(tag);
        push_u32(&mut sfnt, table_checksum(data));
        push_u32(&mut sfnt, offset as u32);
        push_u32(&mut sfnt, data.len() as u32);
        offset += (data.len() + 3) & !3;
    }
    for data in tables.values() {
        sfnt.extend_from_slice(data);
        while sfnt.len() % 4 != 0 {
            sfnt.push(0);
        }
    }
    sfnt
}

/// Synthetic 64x32 RGBA8 emoji atlas containing `'🔥'` (`U+1F525`) and `'🎬'` (`U+1F3AC`).
pub fn build_test_emoji_atlas() -> TestEmojiAtlas {
    let width = 64_u32;
    let height = 32_u32;
    let mut rgba = vec![0_u8; (width * height * 4) as usize];
    for y in 0..height {
        for x in 0..width {
            let idx = ((y * width + x) * 4) as usize;
            if x < 32 {
                rgba[idx..idx + 4].copy_from_slice(&[255, 110, 20, 255]);
            } else {
                rgba[idx..idx + 4].copy_from_slice(&[40, 200, 255, 255]);
            }
        }
    }
    TestEmojiAtlas {
        width,
        height,
        rgba,
        entries: vec![
            EmojiEntry {
                codepoint: 0x1F525,
                x_px: 0,
                y_px: 0,
                width_px: 32,
                height_px: 32,
            },
            EmojiEntry {
                codepoint: 0x1F3AC,
                x_px: 32,
                y_px: 0,
                width_px: 32,
                height_px: 32,
            },
        ],
    }
}
