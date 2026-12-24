pub mod cbor;
mod cbor_read;
mod creative_cbor;
pub mod envelope;
pub mod error;
mod ops_cbor;
mod payload_cbor;
mod snapshot_cbor;

use crate::store::TimelineSnapshot;

pub use cbor::{CborWriter, validate_canonical_cbor};
pub use envelope::WalEnvelope;
pub use error::{
    DocHash, HashError, MAX_CBOR_BYTES, MAX_CBOR_DEPTH, MAX_CBOR_ITEMS, SCHEMA_VERSION,
};

use snapshot_cbor::write_canonical_snapshot;

/// Serializes `snapshot` into canonical history-independent RFC 8949 §4.2 CBOR bytes.
pub fn canonical_snapshot_cbor(snapshot: &TimelineSnapshot) -> Result<Vec<u8>, HashError> {
    let mut writer = CborWriter::new_vec();
    write_canonical_snapshot(&mut writer, snapshot)?;
    Ok(writer.into_inner())
}

/// Computes `BLAKE3(canonical_cbor(snapshot))` by streaming directly into `blake3::Hasher`
/// with zero intermediate multi-megabyte CBOR allocation.
pub fn compute_doc_hash(snapshot: &TimelineSnapshot) -> Result<DocHash, HashError> {
    let mut writer = CborWriter::new(blake3::Hasher::new());
    write_canonical_snapshot(&mut writer, snapshot)?;
    let digest = writer.into_inner().finalize();
    Ok(DocHash::from_bytes(*digest.as_bytes()))
}

/// Computes `DocHash` directly from already-serialized canonical CBOR bytes.
#[must_use]
pub fn compute_cbor_blake3(cbor_bytes: &[u8]) -> DocHash {
    let digest = blake3::hash(cbor_bytes);
    DocHash::from_bytes(*digest.as_bytes())
}
