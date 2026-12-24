use std::fmt;
use std::sync::Arc;

use crate::hash::HashError;
use crate::model::ids::{validate_bounded_name, validate_optional_id};
use crate::model::{
    AssetSha256, Clip, ClipId, Gap, MAX_ID_LEN_BYTES, StoreError, TrackId, TrackItem, TrackKind,
};

/// Hard Power-of-10 cap on operations permitted in one atomic `Transaction`.
pub const MAX_OPS_PER_TRANSACTION: usize = 1_024;

/// Typed errors returned by `Transaction` construction, application, and `TimelineHistory`.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum HistoryError {
    EmptyTransaction,
    MaxOpsExceeded { max: usize },
    RevisionMismatch { expected: u64, actual: u64 },
    Store(StoreError),
    Hash(HashError),
}

impl fmt::Display for HistoryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyTransaction => write!(f, "transaction must contain at least one operation"),
            Self::MaxOpsExceeded { max } => {
                write!(
                    f,
                    "transaction op count exceeds MAX_OPS_PER_TRANSACTION ({max})"
                )
            }
            Self::RevisionMismatch { expected, actual } => {
                write!(
                    f,
                    "transaction base_rev {expected} != committed rev {actual}"
                )
            }
            Self::Store(e) => write!(f, "store error: {e}"),
            Self::Hash(e) => write!(f, "hash/cbor error: {e}"),
        }
    }
}

impl std::error::Error for HistoryError {}

impl From<StoreError> for HistoryError {
    fn from(value: StoreError) -> Self {
        Self::Store(value)
    }
}

impl From<HashError> for HistoryError {
    fn from(value: HashError) -> Self {
        Self::Hash(value)
    }
}

/// Validated opaque transaction identifier (`O(1)` clone via `Arc<str>`).
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct TransactionId(Arc<str>);

impl TransactionId {
    pub fn try_new(value: &str) -> Result<Self, StoreError> {
        if value.is_empty()
            || value.len() > MAX_ID_LEN_BYTES
            || value.trim().is_empty()
            || value.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            return Err(StoreError::InvalidId { field: "tx_id" });
        }
        Ok(Self(Arc::from(value)))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for TransactionId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Provenance actor matching `@muejam/sdk`'s `TransactionActor`.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum TransactionActor {
    Human,
    Agent,
    Script,
    Plugin,
    System,
}

impl TransactionActor {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Human => "human",
            Self::Agent => "agent",
            Self::Script => "script",
            Self::Plugin => "plugin",
            Self::System => "system",
        }
    }

    #[must_use]
    pub fn try_from_str(raw: &str) -> Option<Self> {
        match raw {
            "human" => Some(Self::Human),
            "agent" => Some(Self::Agent),
            "script" => Some(Self::Script),
            "plugin" => Some(Self::Plugin),
            "system" => Some(Self::System),
            _ => None,
        }
    }
}

/// Validated provenance metadata attached to every committed `Transaction`.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TransactionProvenance {
    actor: TransactionActor,
    label: Arc<str>,
    model_id: Option<Arc<str>>,
    prompt_hash_sha256: Option<AssetSha256>,
}

impl TransactionProvenance {
    pub fn try_new(
        actor: TransactionActor,
        label: &str,
        model_id: Option<&str>,
        prompt_hash_sha256: Option<AssetSha256>,
    ) -> Result<Self, HistoryError> {
        let label = validate_bounded_name(label)?;
        let model_id = validate_optional_id(model_id, "model_id")?;
        Ok(Self {
            actor,
            label,
            model_id,
            prompt_hash_sha256,
        })
    }

    #[must_use]
    pub const fn actor(&self) -> TransactionActor {
        self.actor
    }

    #[must_use]
    pub fn label(&self) -> &str {
        &self.label
    }

    #[must_use]
    pub fn model_id(&self) -> Option<&str> {
        self.model_id.as_deref()
    }

    #[must_use]
    pub fn prompt_hash_sha256(&self) -> Option<&AssetSha256> {
        self.prompt_hash_sha256.as_ref()
    }
}

/// Reversible kernel operations over immutable `TimelineSnapshot`.
///
/// Batch/replace variants hold `Arc<[TrackItem]>` so inverse synthesis is `O(1)` (`Arc::clone`)
/// with zero `10,000`-item cloning.
#[derive(Clone, Debug, PartialEq)]
pub enum KernelOp {
    AddTrack {
        track_id: TrackId,
        kind: TrackKind,
        name: Arc<str>,
    },
    RemoveTrack {
        track_id: TrackId,
    },
    RestoreTrack {
        track_id: TrackId,
        kind: TrackKind,
        name: Arc<str>,
        muted: bool,
        locked: bool,
        hidden: bool,
        items: Arc<[TrackItem]>,
    },
    SetTrackState {
        track_id: TrackId,
        muted: Option<bool>,
        locked: Option<bool>,
        hidden: Option<bool>,
    },
    InsertClip {
        track_id: TrackId,
        clip: Clip,
    },
    InsertGap {
        track_id: TrackId,
        gap: Gap,
    },
    UpdateClip {
        track_id: TrackId,
        clip: Clip,
    },
    ReplaceItemWithGap {
        track_id: TrackId,
        clip_id: ClipId,
        gap_id: ClipId,
    },
    RemoveItem {
        track_id: TrackId,
        item_id: ClipId,
    },
    ReplaceTrackItems {
        track_id: TrackId,
        items: Arc<[TrackItem]>,
    },
    ReplaceTracksBatch {
        updates: Vec<(TrackId, Arc<[TrackItem]>)>,
    },
}

/// Validated atomic timeline transaction pending commit (`SRS §3.2`).
#[derive(Clone, Debug, PartialEq)]
pub struct Transaction {
    pub(crate) tx_id: TransactionId,
    pub(crate) base_rev: u64,
    pub(crate) ops: Vec<KernelOp>,
    pub(crate) provenance: TransactionProvenance,
}

impl Transaction {
    pub fn try_new(
        tx_id: TransactionId,
        base_rev: u64,
        ops: Vec<KernelOp>,
        provenance: TransactionProvenance,
    ) -> Result<Self, HistoryError> {
        if ops.is_empty() {
            return Err(HistoryError::EmptyTransaction);
        }
        if ops.len() > MAX_OPS_PER_TRANSACTION {
            return Err(HistoryError::MaxOpsExceeded {
                max: MAX_OPS_PER_TRANSACTION,
            });
        }
        Ok(Self {
            tx_id,
            base_rev,
            ops,
            provenance,
        })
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
    pub fn ops(&self) -> &[KernelOp] {
        &self.ops
    }

    #[must_use]
    pub const fn provenance(&self) -> &TransactionProvenance {
        &self.provenance
    }
}

/// Committed transaction recording synthesized reverse-order `inverse_ops` (`Δ^-1`).
#[derive(Clone, Debug, PartialEq)]
pub struct CommittedTransaction {
    pub(crate) tx_id: TransactionId,
    pub(crate) base_rev: u64,
    pub(crate) next_rev: u64,
    pub(crate) ops: Vec<KernelOp>,
    pub(crate) inverse_ops: Vec<KernelOp>,
    pub(crate) provenance: TransactionProvenance,
}

impl CommittedTransaction {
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
    pub fn ops(&self) -> &[KernelOp] {
        &self.ops
    }

    #[must_use]
    pub fn inverse_ops(&self) -> &[KernelOp] {
        &self.inverse_ops
    }

    #[must_use]
    pub const fn provenance(&self) -> &TransactionProvenance {
        &self.provenance
    }
}
