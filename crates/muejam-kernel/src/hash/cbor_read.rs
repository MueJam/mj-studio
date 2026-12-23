use std::cmp::Ordering;

use super::error::{HashError, MAX_CBOR_BYTES, MAX_CBOR_DEPTH, MAX_CBOR_ITEMS};

pub(crate) struct CborReader<'a> {
    buf: &'a [u8],
    pos: usize,
    items_seen: usize,
}

impl<'a> CborReader<'a> {
    pub(crate) fn new(buf: &'a [u8]) -> Result<Self, HashError> {
        if buf.len() > MAX_CBOR_BYTES {
            return Err(HashError::MaxBytesExceeded {
                max: MAX_CBOR_BYTES,
            });
        }
        Ok(Self {
            buf,
            pos: 0,
            items_seen: 0,
        })
    }

    pub(crate) fn pos(&self) -> usize {
        self.pos
    }

    pub(crate) fn slice_from(&self, start: usize) -> &'a [u8] {
        &self.buf[start..self.pos]
    }

    pub(crate) fn is_eof(&self) -> bool {
        self.pos == self.buf.len()
    }

    fn charge_item(&mut self) -> Result<(), HashError> {
        self.items_seen += 1;
        if self.items_seen > MAX_CBOR_ITEMS {
            return Err(HashError::MaxItemsExceeded {
                max: MAX_CBOR_ITEMS,
            });
        }
        Ok(())
    }

    fn read_byte(&mut self) -> Result<u8, HashError> {
        let byte = *self.buf.get(self.pos).ok_or(HashError::UnexpectedEof)?;
        self.pos += 1;
        Ok(byte)
    }

    fn read_exact_slice(&mut self, len: usize) -> Result<&'a [u8], HashError> {
        let end = self.pos.checked_add(len).ok_or(HashError::UnexpectedEof)?;
        let slice = self
            .buf
            .get(self.pos..end)
            .ok_or(HashError::UnexpectedEof)?;
        self.pos = end;
        Ok(slice)
    }

    /// Reads `(major_type, minimal_argument)` enforcing RFC 8949 §4.2.1 minimal integer width.
    pub(crate) fn read_head(&mut self) -> Result<(u8, u64), HashError> {
        self.charge_item()?;
        let initial = self.read_byte()?;
        let major = initial >> 5;
        let ai = initial & 0x1f;
        let arg = match ai {
            0..=23 => u64::from(ai),
            24 => {
                let v = self.read_byte()?;
                if v < 24 {
                    return Err(HashError::NonMinimalInteger);
                }
                u64::from(v)
            }
            25 => {
                let b = self.read_exact_slice(2)?;
                let v = u16::from_be_bytes([b[0], b[1]]);
                if v <= u16::from(u8::MAX) {
                    return Err(HashError::NonMinimalInteger);
                }
                u64::from(v)
            }
            26 => {
                let b = self.read_exact_slice(4)?;
                let v = u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
                if v <= u32::from(u16::MAX) {
                    return Err(HashError::NonMinimalInteger);
                }
                u64::from(v)
            }
            27 => {
                let b = self.read_exact_slice(8)?;
                let v = u64::from_be_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
                if v <= u64::from(u32::MAX) {
                    return Err(HashError::NonMinimalInteger);
                }
                v
            }
            31 => return Err(HashError::IndefiniteLengthNotAllowed),
            _ => return Err(HashError::InvalidSimpleValue),
        };
        Ok((major, arg))
    }

    pub(crate) fn read_u64(&mut self, field: &'static str) -> Result<u64, HashError> {
        let (major, arg) = self.read_head()?;
        if major != 0 {
            return Err(HashError::InvalidFieldType { field });
        }
        Ok(arg)
    }

    pub(crate) fn read_i64(&mut self, field: &'static str) -> Result<i64, HashError> {
        let (major, arg) = self.read_head()?;
        match major {
            0 => i64::try_from(arg).map_err(|_| HashError::InvalidFieldValue { field }),
            1 if arg == i64::MAX as u64 => Ok(i64::MIN),
            1 => i64::try_from(arg)
                .map(|v| -1 - v)
                .map_err(|_| HashError::InvalidFieldValue { field }),
            _ => Err(HashError::InvalidFieldType { field }),
        }
    }

    pub(crate) fn read_bool(&mut self, field: &'static str) -> Result<bool, HashError> {
        self.charge_item()?;
        match self.read_byte()? {
            0xf4 => Ok(false),
            0xf5 => Ok(true),
            _ => Err(HashError::InvalidFieldType { field }),
        }
    }

    pub(crate) fn peek_is_null(&self) -> Result<bool, HashError> {
        Ok(*self.buf.get(self.pos).ok_or(HashError::UnexpectedEof)? == 0xf6)
    }

    pub(crate) fn consume_null(&mut self, field: &'static str) -> Result<(), HashError> {
        self.charge_item()?;
        if self.read_byte()? == 0xf6 {
            Ok(())
        } else {
            Err(HashError::InvalidFieldType { field })
        }
    }

    /// Reads canonical fixed-width finite `f32` (`0xfa`, rejecting `NaN`, `±∞`, and `-0.0`).
    pub(crate) fn read_f32(&mut self, field: &'static str) -> Result<f32, HashError> {
        self.charge_item()?;
        if self.read_byte()? != 0xfa {
            return Err(HashError::InvalidFieldType { field });
        }
        let b = self.read_exact_slice(4)?;
        let val = f32::from_be_bytes([b[0], b[1], b[2], b[3]]);
        if !val.is_finite() {
            return Err(HashError::NonFiniteFloat);
        }
        if val.to_bits() == (-0.0_f32).to_bits() {
            return Err(HashError::InvalidFieldValue { field });
        }
        Ok(val)
    }

    /// Reads canonical fixed-width finite `f64` (`0xfb`, rejecting `NaN`, `±∞`, and `-0.0`).
    pub(crate) fn read_f64(&mut self, field: &'static str) -> Result<f64, HashError> {
        self.charge_item()?;
        if self.read_byte()? != 0xfb {
            return Err(HashError::InvalidFieldType { field });
        }
        let b = self.read_exact_slice(8)?;
        let val = f64::from_be_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
        if !val.is_finite() {
            return Err(HashError::NonFiniteFloat);
        }
        if val.to_bits() == (-0.0_f64).to_bits() {
            return Err(HashError::InvalidFieldValue { field });
        }
        Ok(val)
    }

    pub(crate) fn read_array_len(&mut self, field: &'static str) -> Result<usize, HashError> {
        let (major, arg) = self.read_head()?;
        if major != 4 {
            return Err(HashError::InvalidFieldType { field });
        }
        usize::try_from(arg).map_err(|_| HashError::MaxItemsExceeded {
            max: MAX_CBOR_ITEMS,
        })
    }

    pub(crate) fn check_key_order(prev: Option<&[u8]>, cur: &[u8]) -> Result<(), HashError> {
        if let Some(p) = prev {
            match p.cmp(cur) {
                Ordering::Equal => return Err(HashError::DuplicateCborKey),
                Ordering::Greater => return Err(HashError::NonCanonicalKeyOrder),
                Ordering::Less => {}
            }
        }
        Ok(())
    }

    pub(crate) fn read_bytes(&mut self, field: &'static str) -> Result<&'a [u8], HashError> {
        let (major, arg) = self.read_head()?;
        if major != 2 {
            return Err(HashError::InvalidFieldType { field });
        }
        let len = usize::try_from(arg).map_err(|_| HashError::UnexpectedEof)?;
        self.read_exact_slice(len)
    }

    pub(crate) fn read_text(&mut self, field: &'static str) -> Result<&'a str, HashError> {
        let (major, arg) = self.read_head()?;
        if major != 3 {
            return Err(HashError::InvalidFieldType { field });
        }
        let len = usize::try_from(arg).map_err(|_| HashError::UnexpectedEof)?;
        let raw = self.read_exact_slice(len)?;
        std::str::from_utf8(raw).map_err(|_| HashError::InvalidUtf8)
    }

    pub(crate) fn read_map_len(&mut self, field: &'static str) -> Result<usize, HashError> {
        let (major, arg) = self.read_head()?;
        if major != 5 {
            return Err(HashError::InvalidFieldType { field });
        }
        usize::try_from(arg).map_err(|_| HashError::MaxItemsExceeded {
            max: MAX_CBOR_ITEMS,
        })
    }

    /// Iteratively validates & skips one complete CBOR item starting at `base_depth`, returning its raw canonical slice.
    pub(crate) fn skip_canonical_item_at_depth(
        &mut self,
        base_depth: usize,
    ) -> Result<&'a [u8], HashError> {
        let item_start = self.pos;
        let mut stack = [SkipFrame::EMPTY; MAX_CBOR_DEPTH];
        let mut depth = 0usize;

        loop {
            if depth > 0 && stack[depth - 1].is_map && stack[depth - 1].expecting_key {
                stack[depth - 1].key_start = self.pos;
            }
            let pushed = self.step_item(&mut stack, &mut depth, base_depth)?;
            if !pushed {
                self.finish_completed_frames(&mut stack, &mut depth)?;
                if depth == 0 {
                    return Ok(&self.buf[item_start..self.pos]);
                }
            }
        }
    }

    fn step_item(
        &mut self,
        stack: &mut [SkipFrame<'a>; MAX_CBOR_DEPTH],
        depth: &mut usize,
        base_depth: usize,
    ) -> Result<bool, HashError> {
        let initial = self.read_byte()?;
        let major = initial >> 5;
        let ai = initial & 0x1f;
        if major == 7 {
            self.charge_item()?;
            return self.step_major7(ai).map(|()| false);
        }
        self.pos -= 1;
        let (_, arg) = self.read_head()?;
        match major {
            0 | 1 => Ok(false),
            2 => {
                let len = usize::try_from(arg).map_err(|_| HashError::UnexpectedEof)?;
                let _ = self.read_exact_slice(len)?;
                Ok(false)
            }
            3 => {
                let len = usize::try_from(arg).map_err(|_| HashError::UnexpectedEof)?;
                let raw = self.read_exact_slice(len)?;
                let _ = std::str::from_utf8(raw).map_err(|_| HashError::InvalidUtf8)?;
                Ok(false)
            }
            4..=6 => self.push_container(major, arg, stack, depth, base_depth),
            _ => Err(HashError::InvalidSimpleValue),
        }
    }

    fn step_major7(&mut self, ai: u8) -> Result<(), HashError> {
        match ai {
            20..=23 => Ok(()), // false (0xf4), true (0xf5), null (0xf6), undefined (0xf7)
            25 => self.read_exact_slice(2).map(|_| ()), // f16
            26 => self.read_exact_slice(4).map(|_| ()), // f32
            27 => self.read_exact_slice(8).map(|_| ()), // f64
            31 => Err(HashError::IndefiniteLengthNotAllowed),
            _ => Err(HashError::InvalidSimpleValue),
        }
    }

    fn push_container(
        &mut self,
        major: u8,
        arg: u64,
        stack: &mut [SkipFrame<'a>; MAX_CBOR_DEPTH],
        depth: &mut usize,
        base_depth: usize,
    ) -> Result<bool, HashError> {
        let remaining = match major {
            4 => arg,
            5 => arg.checked_mul(2).ok_or(HashError::MaxItemsExceeded {
                max: MAX_CBOR_ITEMS,
            })?,
            6 => 1,
            _ => return Err(HashError::InvalidSimpleValue),
        };
        if base_depth.saturating_add(*depth) >= MAX_CBOR_DEPTH {
            return Err(HashError::MaxDepthExceeded {
                max: MAX_CBOR_DEPTH,
            });
        }
        if remaining == 0 {
            return Ok(false);
        }
        stack[*depth] = SkipFrame {
            remaining,
            is_map: major == 5,
            expecting_key: major == 5,
            key_start: 0,
            prev_key: None,
        };
        *depth += 1;
        Ok(true)
    }

    fn finish_completed_frames(
        &self,
        stack: &mut [SkipFrame<'a>; MAX_CBOR_DEPTH],
        depth: &mut usize,
    ) -> Result<(), HashError> {
        while *depth > 0 {
            let top = &mut stack[*depth - 1];
            if top.is_map {
                if top.expecting_key {
                    let key_slice = &self.buf[top.key_start..self.pos];
                    if let Some(prev) = top.prev_key {
                        match prev.cmp(key_slice) {
                            Ordering::Equal => return Err(HashError::DuplicateCborKey),
                            Ordering::Greater => return Err(HashError::NonCanonicalKeyOrder),
                            Ordering::Less => {}
                        }
                    }
                    top.prev_key = Some(key_slice);
                    top.expecting_key = false;
                } else {
                    top.expecting_key = true;
                }
            }
            top.remaining -= 1;
            if top.remaining == 0 {
                *depth -= 1;
            } else {
                break;
            }
        }
        Ok(())
    }
}

#[derive(Copy, Clone)]
struct SkipFrame<'a> {
    remaining: u64,
    is_map: bool,
    expecting_key: bool,
    key_start: usize,
    prev_key: Option<&'a [u8]>,
}

impl SkipFrame<'_> {
    const EMPTY: Self = Self {
        remaining: 0,
        is_map: false,
        expecting_key: false,
        key_start: 0,
        prev_key: None,
    };
}

/// Validates that `bytes` is a single well-formed, canonical RFC 8949 §4.2 CBOR item with no trailing bytes.
pub fn validate_canonical_cbor(bytes: &[u8]) -> Result<(), HashError> {
    let mut reader = CborReader::new(bytes)?;
    let _ = reader.skip_canonical_item_at_depth(0)?;
    if !reader.is_eof() {
        return Err(HashError::TrailingBytes);
    }
    Ok(())
}
