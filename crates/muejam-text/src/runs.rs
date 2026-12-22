use crate::atlas::EmojiAtlas;

const VARIATION_SELECTOR_16: char = '\u{FE0F}';

/// Segmented slice of a caption string preserving exact UTF-8 byte offsets.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum TextRun<'a> {
    Text { text: &'a str, byte_start: u32 },
    Emoji { codepoint: u32, byte_start: u32 },
    Newline { byte_start: u32 },
}

fn flush_text_run<'a>(
    input: &'a str,
    start: &mut Option<usize>,
    end: usize,
    out: &mut Vec<TextRun<'a>>,
) {
    if let Some(s) = start.take()
        && s < end
        && let Some(slice) = input.get(s..end)
    {
        out.push(TextRun::Text {
            text: slice,
            byte_start: s as u32,
        });
    }
}

/// Splits UTF-8 caption text into `Text`, `Emoji`, and `Newline` runs.
///
/// Consumes trailing `U+FE0F` Variation Selector-16 **only** when the preceding codepoint
/// matched a registered entry in `emoji_atlas`, leaving unmatched codepoints intact.
#[must_use]
pub fn segment_runs<'a>(input: &'a str, emoji_atlas: Option<&EmojiAtlas>) -> Vec<TextRun<'a>> {
    let mut runs = Vec::new();
    let mut text_start: Option<usize> = None;
    let mut iter = input.char_indices().peekable();

    while let Some((byte_idx, ch)) = iter.next() {
        if ch == '\r' {
            flush_text_run(input, &mut text_start, byte_idx, &mut runs);
            if matches!(iter.peek(), Some(&(_, '\n'))) {
                let _ = iter.next();
            }
            runs.push(TextRun::Newline {
                byte_start: byte_idx as u32,
            });
            continue;
        }
        if ch == '\n' {
            flush_text_run(input, &mut text_start, byte_idx, &mut runs);
            runs.push(TextRun::Newline {
                byte_start: byte_idx as u32,
            });
            continue;
        }
        let cp = u32::from(ch);
        if emoji_atlas.is_some_and(|atlas| atlas.contains(cp)) {
            flush_text_run(input, &mut text_start, byte_idx, &mut runs);
            if matches!(iter.peek(), Some(&(_, VARIATION_SELECTOR_16))) {
                let _ = iter.next();
            }
            runs.push(TextRun::Emoji {
                codepoint: cp,
                byte_start: byte_idx as u32,
            });
            continue;
        }
        if text_start.is_none() {
            text_start = Some(byte_idx);
        }
    }

    flush_text_run(input, &mut text_start, input.len(), &mut runs);
    runs
}
