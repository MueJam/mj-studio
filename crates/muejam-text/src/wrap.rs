use crate::atlas::GlyphAtlasEntry;
use crate::types::CaptionStyle;

#[derive(Copy, Clone)]
pub(crate) enum LayoutAtom {
    Glyph {
        entry: GlyphAtlasEntry,
        x_advance_px: f32,
        x_offset_px: f32,
        y_offset_px: f32,
        cluster: u32,
    },
    Emoji {
        u0: f32,
        v0: f32,
        u1: f32,
        v1: f32,
        advance_px: f32,
        cluster: u32,
    },
}

impl LayoutAtom {
    pub(crate) fn advance_px(self) -> f32 {
        match self {
            Self::Glyph { x_advance_px, .. } => x_advance_px,
            Self::Emoji { advance_px, .. } => advance_px,
        }
    }

    pub(crate) fn is_whitespace(self) -> bool {
        matches!(self, Self::Glyph { entry, .. } if entry.is_empty)
    }
}

pub(crate) struct WrappedLine {
    pub(crate) atoms: Vec<LayoutAtom>,
    pub(crate) width_px: f32,
}

fn split_paragraph_words(atoms: &[LayoutAtom]) -> Vec<&[LayoutAtom]> {
    let mut tokens = Vec::new();
    let mut idx = 0_usize;
    while idx < atoms.len() {
        let start = idx;
        let is_ws = atoms[idx].is_whitespace();
        while idx < atoms.len() && atoms[idx].is_whitespace() == is_ws {
            idx += 1;
        }
        tokens.push(&atoms[start..idx]);
    }
    tokens
}

/// Trims trailing whitespace atoms before finalizing a wrapped line so Center/Right alignment
/// is never biased left by an invisible trailing space advance.
fn finalize_line(mut atoms: Vec<LayoutAtom>) -> WrappedLine {
    while atoms.last().is_some_and(|a| a.is_whitespace()) {
        let _ = atoms.pop();
    }
    let width_px: f32 = atoms.iter().map(|a| a.advance_px()).sum();
    WrappedLine { atoms, width_px }
}

pub(crate) fn wrap_paragraphs(
    paragraphs: &[Vec<LayoutAtom>],
    style: &CaptionStyle,
) -> Vec<WrappedLine> {
    let mut lines = Vec::new();
    let char_cap = style.max_chars_per_line.unwrap_or(u32::MAX) as usize;

    for para in paragraphs {
        if para.is_empty() {
            lines.push(WrappedLine {
                atoms: Vec::new(),
                width_px: 0.0,
            });
            continue;
        }
        let mut cur_atoms: Vec<LayoutAtom> = Vec::new();
        let mut cur_w = 0.0_f32;
        for token in split_paragraph_words(para) {
            let tok_w: f32 = token.iter().map(|a| a.advance_px()).sum();
            let tok_is_ws = token.first().is_some_and(|a| a.is_whitespace());
            if cur_atoms.is_empty() && tok_is_ws {
                continue;
            }
            let exceeds_w = !cur_atoms.is_empty() && cur_w + tok_w > style.max_line_width_px;
            let exceeds_c = !cur_atoms.is_empty() && cur_atoms.len() + token.len() > char_cap;
            if exceeds_w || exceeds_c {
                lines.push(finalize_line(std::mem::take(&mut cur_atoms)));
                cur_w = 0.0;
                if tok_is_ws {
                    continue;
                }
            }
            cur_atoms.extend_from_slice(token);
            cur_w += tok_w;
        }
        lines.push(finalize_line(cur_atoms));
    }
    lines
}
