use std::fmt;

/// Current canonical CBOR & WAL envelope schema version (`REQ-DATA-05`).
pub const SCHEMA_VERSION: u32 = 1;

/// Maximum iterative nesting depth for CBOR decoding/skipping (zero recursion).
pub const MAX_CBOR_DEPTH: usize = 16;

/// Maximum CBOR payload byte size (`16 MiB`).
pub const MAX_CBOR_BYTES: usize = 16 * 1024 * 1024;

/// Maximum total CBOR items scanned in a single validation/decode call.
pub const MAX_CBOR_ITEMS: usize = 1_000_000;

/// Typed errors returned by canonical CBOR codec, BLAKE3 hashing, and WAL envelope parsing.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum HashError {
    UnexpectedEof,
    TrailingBytes,
    IndefiniteLengthNotAllowed,
    NonMinimalInteger,
    InvalidSimpleValue,
    InvalidUtf8,
    NonFiniteFloat,
    MaxDepthExceeded { max: usize },
    MaxItemsExceeded { max: usize },
    MaxBytesExceeded { max: usize },
    DuplicateCborKey,
    NonCanonicalKeyOrder,
    InvalidSchemaVersion,
    MissingRequiredField { field: &'static str },
    InvalidFieldType { field: &'static str },
    InvalidFieldValue { field: &'static str },
}

impl fmt::Display for HashError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::UnexpectedEof => write!(f, "unexpected end of CBOR input"),
            Self::TrailingBytes => write!(f, "trailing bytes after canonical CBOR item"),
            Self::IndefiniteLengthNotAllowed => write!(f, "indefinite-length CBOR forbidden"),
            Self::NonMinimalInteger => write!(f, "non-minimal CBOR integer encoding"),
            Self::InvalidSimpleValue => write!(f, "unsupported or invalid CBOR simple value"),
            Self::InvalidUtf8 => write!(f, "invalid UTF-8 in CBOR text string"),
            Self::NonFiniteFloat => write!(f, "non-finite float cannot be canonically encoded"),
            Self::MaxDepthExceeded { max } => write!(f, "CBOR depth exceeds max ({max})"),
            Self::MaxItemsExceeded { max } => write!(f, "CBOR item count exceeds max ({max})"),
            Self::MaxBytesExceeded { max } => write!(f, "CBOR byte length exceeds max ({max})"),
            Self::DuplicateCborKey => write!(f, "duplicate key in CBOR map"),
            Self::NonCanonicalKeyOrder => {
                write!(f, "CBOR map keys violate RFC 8949 bytewise order")
            }
            Self::InvalidSchemaVersion => write!(f, "schema_ver must be >= 1"),
            Self::MissingRequiredField { field } => write!(f, "missing required field '{field}'"),
            Self::InvalidFieldType { field } => write!(f, "unexpected CBOR type for '{field}'"),
            Self::InvalidFieldValue { field } => write!(f, "invalid value for field '{field}'"),
        }
    }
}

impl std::error::Error for HashError {}

/// 32-byte canonical BLAKE3 logical timeline document hash (`ADR-0003`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct DocHash([u8; 32]);

impl DocHash {
    #[must_use]
    pub const fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    #[must_use]
    pub fn to_hex(&self) -> String {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(64);
        for &b in &self.0 {
            out.push(char::from(HEX[usize::from(b >> 4)]));
            out.push(char::from(HEX[usize::from(b & 0x0f)]));
        }
        out
    }
}

impl fmt::Display for DocHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_hex())
    }
}
