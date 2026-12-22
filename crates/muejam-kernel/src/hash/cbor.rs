use super::error::HashError;

pub(crate) use super::cbor_read::CborReader;
pub use super::cbor_read::validate_canonical_cbor;

/// Byte sink for zero-copy streaming CBOR serialization (`Vec<u8>` or `blake3::Hasher`).
pub(crate) trait CborSink {
    fn push_byte(&mut self, byte: u8);
    fn push_slice(&mut self, bytes: &[u8]);
}

impl CborSink for Vec<u8> {
    fn push_byte(&mut self, byte: u8) {
        self.push(byte);
    }

    fn push_slice(&mut self, bytes: &[u8]) {
        self.extend_from_slice(bytes);
    }
}

impl CborSink for blake3::Hasher {
    fn push_byte(&mut self, byte: u8) {
        self.update(&[byte]);
    }

    fn push_slice(&mut self, bytes: &[u8]) {
        self.update(bytes);
    }
}

/// Deterministic RFC 8949 §4.2 CBOR writer (RFC 8949 §4.2.3 fixed-width finite `f32`/`f64` profile, `-0.0 -> +0.0`).
pub struct CborWriter<S> {
    sink: S,
}

impl CborWriter<Vec<u8>> {
    #[must_use]
    pub fn new_vec() -> Self {
        Self { sink: Vec::new() }
    }
}

impl<S> CborWriter<S> {
    pub(crate) fn new(sink: S) -> Self {
        Self { sink }
    }

    #[must_use]
    pub fn into_inner(self) -> S {
        self.sink
    }
}

#[allow(private_bounds)]
impl<S: CborSink> CborWriter<S> {
    fn write_major_u64(&mut self, major: u8, value: u64) {
        let prefix = major << 5;
        if value <= 23 {
            self.sink.push_byte(prefix | (value as u8));
        } else if value <= u64::from(u8::MAX) {
            self.sink.push_byte(prefix | 24);
            self.sink.push_byte(value as u8);
        } else if value <= u64::from(u16::MAX) {
            self.sink.push_byte(prefix | 25);
            self.sink.push_slice(&(value as u16).to_be_bytes());
        } else if value <= u64::from(u32::MAX) {
            self.sink.push_byte(prefix | 26);
            self.sink.push_slice(&(value as u32).to_be_bytes());
        } else {
            self.sink.push_byte(prefix | 27);
            self.sink.push_slice(&value.to_be_bytes());
        }
    }

    pub fn write_u64(&mut self, value: u64) {
        self.write_major_u64(0, value);
    }

    /// Encodes signed `i64` in minimal RFC 8949 form (`i64::MIN`-safe via `unsigned_abs() - 1`).
    pub fn write_i64(&mut self, value: i64) {
        if value >= 0 {
            self.write_major_u64(0, value as u64);
        } else {
            self.write_major_u64(1, value.unsigned_abs() - 1);
        }
    }

    pub fn write_bytes(&mut self, bytes: &[u8]) {
        self.write_major_u64(2, bytes.len() as u64);
        self.sink.push_slice(bytes);
    }

    pub fn write_text(&mut self, text: &str) {
        self.write_major_u64(3, text.len() as u64);
        self.sink.push_slice(text.as_bytes());
    }

    pub fn write_array_header(&mut self, len: usize) {
        self.write_major_u64(4, len as u64);
    }

    pub fn write_map_header(&mut self, pairs: usize) {
        self.write_major_u64(5, pairs as u64);
    }

    pub fn write_bool(&mut self, value: bool) {
        self.sink.push_byte(if value { 0xf5 } else { 0xf4 });
    }

    pub fn write_null(&mut self) {
        self.sink.push_byte(0xf6);
    }

    pub fn write_f32(&mut self, value: f32) -> Result<(), HashError> {
        if !value.is_finite() {
            return Err(HashError::NonFiniteFloat);
        }
        let canonical = if value == 0.0 { 0.0 } else { value };
        self.sink.push_byte(0xfa);
        self.sink.push_slice(&canonical.to_bits().to_be_bytes());
        Ok(())
    }

    pub fn write_f64(&mut self, value: f64) -> Result<(), HashError> {
        if !value.is_finite() {
            return Err(HashError::NonFiniteFloat);
        }
        let canonical = if value == 0.0 { 0.0 } else { value };
        self.sink.push_byte(0xfb);
        self.sink.push_slice(&canonical.to_bits().to_be_bytes());
        Ok(())
    }

    pub fn write_raw_item(&mut self, raw_cbor: &[u8]) {
        self.sink.push_slice(raw_cbor);
    }
}

/// Encodes a CBOR text key into standalone canonical bytes for RFC 8949 §4.2.1 bytewise sorting.
pub(crate) fn encode_text_key_bytes(key: &str) -> Vec<u8> {
    let mut w = CborWriter::new_vec();
    w.write_text(key);
    w.into_inner()
}
