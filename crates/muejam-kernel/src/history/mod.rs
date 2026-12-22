mod apply;
pub mod tx;

use std::collections::VecDeque;
use std::sync::Arc;

use crate::hash::{DocHash, WalEnvelope, compute_doc_hash};
use crate::store::TimelineSnapshot;

pub use apply::{apply_ops, apply_transaction};
pub use tx::{
    CommittedTransaction, HistoryError, KernelOp, MAX_OPS_PER_TRANSACTION, Transaction,
    TransactionActor, TransactionId, TransactionProvenance,
};

/// Maximum local undo steps retained in the `O(1)` snapshot ring (`ADR-0003`, `REQ-TIM-03`).
pub const MAX_UNDO_STEPS: usize = 200;

/// Single committed point inside the `O(1)` undo/redo snapshot ring.
#[derive(Clone, Debug, PartialEq)]
pub struct CommittedEntry {
    snapshot: TimelineSnapshot,
    doc_hash: DocHash,
    committed_tx: Option<Arc<CommittedTransaction>>,
}

impl CommittedEntry {
    #[must_use]
    pub const fn snapshot(&self) -> &TimelineSnapshot {
        &self.snapshot
    }

    #[must_use]
    pub const fn doc_hash(&self) -> DocHash {
        self.doc_hash
    }

    #[must_use]
    pub fn committed_tx(&self) -> Option<&Arc<CommittedTransaction>> {
        self.committed_tx.as_ref()
    }
}

/// `O(1)` 200-step immutable snapshot undo/redo ring with zero-hash transient live-drag drafts.
#[derive(Clone, Debug)]
pub struct TimelineHistory {
    entries: VecDeque<CommittedEntry>,
    cursor: usize,
    draft: Option<TimelineSnapshot>,
    hash_computations: u64,
    wal_commits: u64,
}

impl TimelineHistory {
    /// Initializes history with `initial` as committed entry #0 (computes initial canonical BLAKE3 hash once).
    pub fn try_new(initial: TimelineSnapshot) -> Result<Self, HistoryError> {
        let doc_hash = compute_doc_hash(&initial)?;
        let mut entries = VecDeque::with_capacity(MAX_UNDO_STEPS + 1);
        entries.push_back(CommittedEntry {
            snapshot: initial,
            doc_hash,
            committed_tx: None,
        });
        Ok(Self {
            entries,
            cursor: 0,
            draft: None,
            hash_computations: 1,
            wal_commits: 0,
        })
    }

    #[must_use]
    pub fn committed_entry(&self) -> &CommittedEntry {
        &self.entries[self.cursor]
    }

    #[must_use]
    pub fn committed_snapshot(&self) -> &TimelineSnapshot {
        self.committed_entry().snapshot()
    }

    #[must_use]
    pub fn committed_doc_hash(&self) -> DocHash {
        self.committed_entry().doc_hash()
    }

    /// Returns the active live-drag draft if present, else the current committed snapshot (`O(1)`).
    #[must_use]
    pub fn active_snapshot(&self) -> &TimelineSnapshot {
        self.draft
            .as_ref()
            .unwrap_or_else(|| self.committed_snapshot())
    }

    #[must_use]
    pub const fn has_active_draft(&self) -> bool {
        self.draft.is_some()
    }

    #[must_use]
    pub const fn undo_depth(&self) -> usize {
        self.cursor
    }

    #[must_use]
    pub fn redo_depth(&self) -> usize {
        self.entries.len().saturating_sub(1 + self.cursor)
    }

    #[must_use]
    pub const fn can_undo(&self) -> bool {
        self.cursor > 0
    }

    #[must_use]
    pub fn can_redo(&self) -> bool {
        self.cursor + 1 < self.entries.len()
    }

    #[must_use]
    pub const fn hash_computations(&self) -> u64 {
        self.hash_computations
    }

    #[must_use]
    pub const fn wal_commits(&self) -> u64 {
        self.wal_commits
    }

    /// Applies transient live-drag preview `ops` from the committed snapshot with **0 hashes and 0 WAL writes**.
    pub fn preview_draft_ops(
        &mut self,
        ops: &[KernelOp],
    ) -> Result<&TimelineSnapshot, HistoryError> {
        let base = self.committed_snapshot();
        let (next, _) = apply_ops(base, ops)?;
        self.draft = Some(next);
        Ok(self.active_snapshot())
    }

    /// Chains transient live-drag preview `ops` onto the current draft (or committed snapshot) with **0 hashes and 0 WAL writes**.
    pub fn update_draft_ops(
        &mut self,
        ops: &[KernelOp],
    ) -> Result<&TimelineSnapshot, HistoryError> {
        let base = self.active_snapshot();
        let (next, _) = apply_ops(base, ops)?;
        self.draft = Some(next);
        Ok(self.active_snapshot())
    }

    /// Discards any active live-drag draft in `O(1)` without hashing or mutating committed history.
    pub fn discard_draft(&mut self) {
        self.draft = None;
    }

    /// Commits `tx` atomically, computes canonical BLAKE3 `DocHash` once, updates the 200-step ring, and emits `WalEnvelope`.
    pub fn commit_transaction(&mut self, tx: Transaction) -> Result<WalEnvelope, HistoryError> {
        let base_entry = &self.entries[self.cursor];
        let base_hash = base_entry.doc_hash;
        let (next_snapshot, committed_tx) = apply_transaction(&base_entry.snapshot, &tx)?;
        let doc_hash = compute_doc_hash(&next_snapshot)?;
        let envelope = WalEnvelope::from_commit(
            committed_tx.tx_id().clone(),
            committed_tx.base_rev(),
            next_snapshot.snapshot_rev(),
            base_hash,
            doc_hash,
            committed_tx.provenance().clone(),
            committed_tx.ops(),
        )?;

        self.draft = None;
        self.entries.truncate(self.cursor + 1);
        self.entries.push_back(CommittedEntry {
            snapshot: next_snapshot,
            doc_hash,
            committed_tx: Some(Arc::new(committed_tx)),
        });
        if self.entries.len() > MAX_UNDO_STEPS + 1 {
            let _ = self.entries.pop_front();
        }
        self.cursor = self.entries.len().saturating_sub(1);
        self.hash_computations = self.hash_computations.saturating_add(1);
        self.wal_commits = self.wal_commits.saturating_add(1);
        Ok(envelope)
    }

    /// Restores the previous immutable committed snapshot pointer in `O(1)` (0 hashing, 0 clip cloning).
    pub fn undo(&mut self) -> Option<&CommittedEntry> {
        self.draft = None;
        if self.cursor == 0 {
            return None;
        }
        self.cursor -= 1;
        Some(&self.entries[self.cursor])
    }

    /// Advances to the next immutable committed snapshot pointer in `O(1)` (0 hashing, 0 clip cloning).
    pub fn redo(&mut self) -> Option<&CommittedEntry> {
        self.draft = None;
        if self.cursor + 1 >= self.entries.len() {
            return None;
        }
        self.cursor += 1;
        Some(&self.entries[self.cursor])
    }
}
