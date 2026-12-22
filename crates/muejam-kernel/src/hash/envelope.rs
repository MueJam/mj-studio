use std::cmp::Ordering;

use crate::history::{KernelOp, TransactionActor, TransactionId, TransactionProvenance};
use crate::model::AssetSha256;

use super::cbor::{CborReader, CborWriter, encode_text_key_bytes};
use super::error::{DocHash, HashError, SCHEMA_VERSION};
use super::ops_cbor::encode_ops_cbor;

/// Forward-compatible WAL commit envelope with unknown CBOR field preservation (`REQ-DATA-05`).
#[derive(Clone, Debug, PartialEq)]
pub struct WalEnvelope {
    schema_ver: u32,
    tx_id: TransactionId,
    base_rev: u64,
    next_rev: u64,
    base_hash: DocHash,
    doc_hash: DocHash,
    provenance: TransactionProvenance,
    ops_count: u32,
    ops_cbor: Vec<u8>,
    unknown_fields: Vec<(String, Vec<u8>)>,
}

impl WalEnvelope {
    pub(crate) fn from_commit(
        tx_id: TransactionId,
        base_rev: u64,
        next_rev: u64,
        base_hash: DocHash,
        doc_hash: DocHash,
        provenance: TransactionProvenance,
        ops: &[KernelOp],
    ) -> Result<Self, HashError> {
        let ops_cbor = encode_ops_cbor(ops)?;
        let ops_count = u32::try_from(ops.len())
            .map_err(|_| HashError::InvalidFieldValue { field: "ops_count" })?;
        Ok(Self {
            schema_ver: SCHEMA_VERSION,
            tx_id,
            base_rev,
            next_rev,
            base_hash,
            doc_hash,
            provenance,
            ops_count,
            ops_cbor,
            unknown_fields: Vec::new(),
        })
    }

    #[must_use]
    pub const fn schema_ver(&self) -> u32 {
        self.schema_ver
    }

    #[must_use]
    pub fn tx_id(&self) -> &TransactionId {
        &self.tx_id
    }

    #[must_use]
    pub const fn base_rev(&self) -> u64 {
        self.base_rev
    }

    #[must_use]
    pub const fn next_rev(&self) -> u64 {
        self.next_rev
    }

    #[must_use]
    pub const fn base_hash(&self) -> DocHash {
        self.base_hash
    }

    #[must_use]
    pub const fn doc_hash(&self) -> DocHash {
        self.doc_hash
    }

    #[must_use]
    pub const fn provenance(&self) -> &TransactionProvenance {
        &self.provenance
    }

    #[must_use]
    pub const fn ops_count(&self) -> u32 {
        self.ops_count
    }

    #[must_use]
    pub fn ops_cbor(&self) -> &[u8] {
        &self.ops_cbor
    }

    #[must_use]
    pub fn unknown_fields(&self) -> &[(String, Vec<u8>)] {
        &self.unknown_fields
    }

    /// Encodes this envelope into canonical RFC 8949 §4.2 CBOR, preserving unknown fields in sorted key order.
    pub fn encode_cbor(&self) -> Result<Vec<u8>, HashError> {
        let mut pairs: Vec<(Vec<u8>, Vec<u8>)> = Vec::with_capacity(9 + self.unknown_fields.len());
        push_known_field(&mut pairs, "tx_id", |w| w.write_text(self.tx_id.as_str()));
        push_known_field(&mut pairs, "base_rev", |w| w.write_u64(self.base_rev));
        push_known_field(&mut pairs, "doc_hash", |w| {
            w.write_bytes(self.doc_hash.as_bytes())
        });
        push_known_field(&mut pairs, "next_rev", |w| w.write_u64(self.next_rev));
        push_known_field(&mut pairs, "ops_cbor", |w| w.write_bytes(&self.ops_cbor));
        push_known_field(&mut pairs, "base_hash", |w| {
            w.write_bytes(self.base_hash.as_bytes())
        });
        push_known_field(&mut pairs, "ops_count", |w| {
            w.write_u64(u64::from(self.ops_count))
        });
        push_known_field(&mut pairs, "provenance", |w| {
            write_provenance(w, &self.provenance)
        });
        push_known_field(&mut pairs, "schema_ver", |w| {
            w.write_u64(u64::from(self.schema_ver))
        });
        for (k, raw_val) in &self.unknown_fields {
            pairs.push((encode_text_key_bytes(k), raw_val.clone()));
        }
        pairs.sort_by(|a, b| a.0.cmp(&b.0));

        let mut out = CborWriter::new_vec();
        out.write_map_header(pairs.len());
        for (k_bytes, v_bytes) in &pairs {
            out.write_raw_item(k_bytes);
            out.write_raw_item(v_bytes);
        }
        Ok(out.into_inner())
    }

    /// Decodes a canonical CBOR `WalEnvelope`, rejecting `schema_ver == 0` and preserving unknown keys verbatim.
    pub fn decode_cbor(bytes: &[u8]) -> Result<Self, HashError> {
        let mut reader = CborReader::new(bytes)?;
        let map_len = reader.read_map_len("wal_envelope")?;
        let mut acc = EnvelopeAcc::default();
        let mut prev_key: Option<&[u8]> = None;

        for _ in 0..map_len {
            let key_start = reader.pos();
            let key = reader.read_text("map_key")?;
            let key_bytes = &bytes[key_start..reader.pos()];
            check_key_order(prev_key, key_bytes)?;
            prev_key = Some(key_bytes);
            acc.read_field(key, &mut reader)?;
        }
        if !reader.is_eof() {
            return Err(HashError::TrailingBytes);
        }
        acc.finish()
    }
}

fn check_key_order(prev: Option<&[u8]>, cur: &[u8]) -> Result<(), HashError> {
    if let Some(p) = prev {
        match p.cmp(cur) {
            Ordering::Equal => return Err(HashError::DuplicateCborKey),
            Ordering::Greater => return Err(HashError::NonCanonicalKeyOrder),
            Ordering::Less => {}
        }
    }
    Ok(())
}

fn push_known_field(
    pairs: &mut Vec<(Vec<u8>, Vec<u8>)>,
    key: &str,
    encode_val: impl FnOnce(&mut CborWriter<Vec<u8>>),
) {
    let mut vw = CborWriter::new_vec();
    encode_val(&mut vw);
    pairs.push((encode_text_key_bytes(key), vw.into_inner()));
}

#[derive(Default)]
struct EnvelopeAcc {
    schema_ver: Option<u32>,
    tx_id: Option<TransactionId>,
    base_rev: Option<u64>,
    next_rev: Option<u64>,
    base_hash: Option<DocHash>,
    doc_hash: Option<DocHash>,
    provenance: Option<TransactionProvenance>,
    ops_count: Option<u32>,
    ops_cbor: Option<Vec<u8>>,
    unknown_fields: Vec<(String, Vec<u8>)>,
}

impl EnvelopeAcc {
    fn read_field(&mut self, key: &str, r: &mut CborReader<'_>) -> Result<(), HashError> {
        match key {
            "schema_ver" => {
                let raw = r.read_u64("schema_ver")?;
                let ver = u32::try_from(raw).map_err(|_| HashError::InvalidSchemaVersion)?;
                if ver == 0 {
                    return Err(HashError::InvalidSchemaVersion);
                }
                self.schema_ver = Some(ver);
            }
            "tx_id" => {
                let s = r.read_text("tx_id")?;
                self.tx_id = Some(
                    TransactionId::try_new(s)
                        .map_err(|_| HashError::InvalidFieldValue { field: "tx_id" })?,
                );
            }
            "base_rev" => self.base_rev = Some(r.read_u64("base_rev")?),
            "next_rev" => self.next_rev = Some(r.read_u64("next_rev")?),
            "base_hash" => self.base_hash = Some(read_doc_hash(r, "base_hash")?),
            "doc_hash" => self.doc_hash = Some(read_doc_hash(r, "doc_hash")?),
            "ops_count" => {
                let raw = r.read_u64("ops_count")?;
                self.ops_count = Some(
                    u32::try_from(raw)
                        .map_err(|_| HashError::InvalidFieldValue { field: "ops_count" })?,
                );
            }
            "ops_cbor" => self.ops_cbor = Some(r.read_bytes("ops_cbor")?.to_vec()),
            "provenance" => self.provenance = Some(read_provenance(r)?),
            other => {
                let raw = r.skip_canonical_item_at_depth(1)?;
                self.unknown_fields.push((other.to_owned(), raw.to_vec()));
            }
        }
        Ok(())
    }

    fn finish(self) -> Result<WalEnvelope, HashError> {
        Ok(WalEnvelope {
            schema_ver: self.schema_ver.ok_or(HashError::MissingRequiredField {
                field: "schema_ver",
            })?,
            tx_id: self
                .tx_id
                .ok_or(HashError::MissingRequiredField { field: "tx_id" })?,
            base_rev: self
                .base_rev
                .ok_or(HashError::MissingRequiredField { field: "base_rev" })?,
            next_rev: self
                .next_rev
                .ok_or(HashError::MissingRequiredField { field: "next_rev" })?,
            base_hash: self
                .base_hash
                .ok_or(HashError::MissingRequiredField { field: "base_hash" })?,
            doc_hash: self
                .doc_hash
                .ok_or(HashError::MissingRequiredField { field: "doc_hash" })?,
            provenance: self.provenance.ok_or(HashError::MissingRequiredField {
                field: "provenance",
            })?,
            ops_count: self
                .ops_count
                .ok_or(HashError::MissingRequiredField { field: "ops_count" })?,
            ops_cbor: self
                .ops_cbor
                .ok_or(HashError::MissingRequiredField { field: "ops_cbor" })?,
            unknown_fields: self.unknown_fields,
        })
    }
}

fn read_doc_hash(r: &mut CborReader<'_>, field: &'static str) -> Result<DocHash, HashError> {
    let raw = r.read_bytes(field)?;
    let arr: [u8; 32] = raw
        .try_into()
        .map_err(|_| HashError::InvalidFieldValue { field })?;
    Ok(DocHash::from_bytes(arr))
}

fn write_provenance(w: &mut CborWriter<Vec<u8>>, p: &TransactionProvenance) {
    let mut pairs = 2usize;
    if p.model_id().is_some() {
        pairs += 1;
    }
    if p.prompt_hash_sha256().is_some() {
        pairs += 1;
    }
    w.write_map_header(pairs);
    w.write_text("actor");
    w.write_text(p.actor().as_str());
    w.write_text("label");
    w.write_text(p.label());
    if let Some(m) = p.model_id() {
        w.write_text("model_id");
        w.write_text(m);
    }
    if let Some(h) = p.prompt_hash_sha256() {
        w.write_text("prompt_hash_sha256");
        w.write_text(h.as_str());
    }
}

fn read_provenance(r: &mut CborReader<'_>) -> Result<TransactionProvenance, HashError> {
    let map_len = r.read_map_len("provenance")?;
    let mut actor: Option<TransactionActor> = None;
    let mut label: Option<String> = None;
    let mut model_id: Option<String> = None;
    let mut prompt_hash: Option<AssetSha256> = None;
    let mut prev_key: Option<&[u8]> = None;

    for _ in 0..map_len {
        let key_start = r.pos();
        let key = r.read_text("provenance_key")?;
        let key_bytes = r.slice_from(key_start);
        check_key_order(prev_key, key_bytes)?;
        prev_key = Some(key_bytes);

        match key {
            "actor" => {
                actor = Some(
                    TransactionActor::try_from_str(r.read_text("actor")?)
                        .ok_or(HashError::InvalidFieldValue { field: "actor" })?,
                );
            }
            "label" => label = Some(r.read_text("label")?.to_owned()),
            "model_id" => model_id = Some(r.read_text("model_id")?.to_owned()),
            "prompt_hash_sha256" => {
                prompt_hash = Some(
                    AssetSha256::try_new(r.read_text("prompt_hash_sha256")?).map_err(|_| {
                        HashError::InvalidFieldValue {
                            field: "prompt_hash_sha256",
                        }
                    })?,
                );
            }
            _ => {
                let _ = r.skip_canonical_item_at_depth(2)?;
            }
        }
    }
    let actor = actor.ok_or(HashError::MissingRequiredField { field: "actor" })?;
    let label = label.ok_or(HashError::MissingRequiredField { field: "label" })?;
    TransactionProvenance::try_new(actor, &label, model_id.as_deref(), prompt_hash).map_err(|_| {
        HashError::InvalidFieldValue {
            field: "provenance",
        }
    })
}
