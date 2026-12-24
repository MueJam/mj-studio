use crate::hash::{WalEnvelope, canonical_snapshot_cbor, compute_doc_hash};
use crate::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
    apply_ops,
};
use crate::index::{FramePlanBuffer, TimelineIntervalIndex};
use crate::model::{ClipId, TimelineConfig, TrackKind};
use crate::spatial::evaluate_clip_spatial;
use crate::store::TimelineSnapshot;
use crate::time::RationalRate;
use crate::verifier::{Stage1VerifyInput, verify_stage1_with_index};

use super::cbor_decode::decode_snapshot_cbor;
use super::cbor_decode_ops::decode_ops_cbor;
use super::codec::{
    KernelAbiError, code_to_color_space, encode_stage1_report, f64_to_non_neg_flicks,
    i64_to_js_f64, non_zero_u32, parse_caption_boxes_u32, parse_luma_inputs,
    parse_stage1_config_and_loudness, u64_to_js_f64,
};

/// Flat typed-array input bundle for `KernelSession::verify_stage1_flat`.
#[derive(Copy, Clone, Debug)]
pub struct Stage1FlatInput<'a> {
    pub safe_and_thresholds_f64: &'a [f64],
    pub flags_u32: u32,
    pub loudness_and_pause_f64: &'a [f64],
    pub caption_boxes_u32: &'a [u32],
    pub luma_summaries_f64: &'a [f64],
    pub luma_sample_timestamps_f64: &'a [f64],
    pub luma_sample_counts_u32: &'a [u32],
    pub luma_samples_f32: &'a [f32],
}

/// Pure-Rust stateful timeline kernel session (zero `JsValue`, safely testable on native & WASM).
#[derive(Clone, Debug)]
pub struct KernelSession {
    pub(crate) history: TimelineHistory,
    pub(crate) index: TimelineIntervalIndex,
    pub(crate) frame_buf: FramePlanBuffer,
    pub(crate) tx_seq: u64,
    pub(crate) last_verify_metrics: Vec<f64>,
}

const fn track_kind_code(kind: TrackKind) -> u32 {
    match kind {
        TrackKind::Main => 0,
        TrackKind::Overlay => 1,
        TrackKind::Audio => 2,
        TrackKind::Caption => 3,
    }
}

impl KernelSession {
    pub fn try_new(
        width_px: u32,
        height_px: u32,
        fps_num: u32,
        fps_den: u32,
        color_space_code: u32,
        audio_sample_rate_hz: u32,
    ) -> Result<Self, KernelAbiError> {
        let cfg = TimelineConfig::new(
            non_zero_u32(width_px, "width_px")?,
            non_zero_u32(height_px, "height_px")?,
            RationalRate::new(fps_num, fps_den)?,
            code_to_color_space(color_space_code)?,
            non_zero_u32(audio_sample_rate_hz, "audio_sample_rate_hz")?,
        );
        Self::from_snapshot(TimelineSnapshot::new(cfg))
    }

    /// Cold-open restore from canonical RFC 8949 CBOR snapshot bytes (`T-010`).
    pub fn from_snapshot_cbor(bytes: &[u8]) -> Result<Self, KernelAbiError> {
        let snap = decode_snapshot_cbor(bytes)?;
        Self::from_snapshot(snap)
    }

    pub(crate) fn from_snapshot(snap: TimelineSnapshot) -> Result<Self, KernelAbiError> {
        let mut index = TimelineIntervalIndex::new();
        let _ = index.sync(&snap);
        let history = TimelineHistory::try_new(snap)?;
        Ok(Self {
            history,
            index,
            frame_buf: FramePlanBuffer::with_capacity(64),
            tx_seq: 0,
            last_verify_metrics: Vec::new(),
        })
    }

    /// `O(1)` CoW snapshot fork for agent sandbox / speculative evaluation (`T-021`).
    pub fn fork_slice(&self) -> Result<Self, KernelAbiError> {
        let snap = self.history.committed_snapshot().clone();
        let mut forked = Self::from_snapshot(snap)?;
        forked.tx_seq = self.tx_seq;
        forked.last_verify_metrics.clear();
        Ok(forked)
    }

    /// Replays a persisted `WalEnvelope` CBOR frame with pre-commit `doc_hash` verification (atomic rollback on mismatch).
    pub fn replay_wal_envelope_cbor(&mut self, bytes: &[u8]) -> Result<String, KernelAbiError> {
        let env = WalEnvelope::decode_cbor(bytes)?;
        let cur_snap = self.history.committed_snapshot();
        let cur_hash = self.history.committed_doc_hash();
        if env.base_hash() != cur_hash {
            return Err(KernelAbiError::wal_mismatch("base_hash mismatch"));
        }
        if env.base_rev() != cur_snap.snapshot_rev() {
            return Err(KernelAbiError::wal_mismatch("base_rev mismatch"));
        }
        let ops = decode_ops_cbor(env.ops_cbor())?;
        if ops.len() != env.ops_count() as usize {
            return Err(KernelAbiError::wal_mismatch("ops_count mismatch"));
        }
        // Pre-validate resulting snapshot and doc_hash BEFORE mutating self.history.
        let (candidate, _) = apply_ops(cur_snap, &ops)?;
        if candidate.snapshot_rev() != env.next_rev() {
            return Err(KernelAbiError::wal_mismatch("next_rev mismatch"));
        }
        let cand_hash = compute_doc_hash(&candidate)?;
        if cand_hash != env.doc_hash() {
            return Err(KernelAbiError::wal_mismatch("resulting doc_hash mismatch"));
        }
        let tx = Transaction::try_new(
            env.tx_id().clone(),
            env.base_rev(),
            ops,
            env.provenance().clone(),
        )?;
        let committed = self.history.commit_transaction(tx)?;
        let parsed_seq = env
            .tx_id()
            .as_str()
            .strip_prefix("tx_")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        self.tx_seq = self.tx_seq.max(parsed_seq).max(env.next_rev());
        Ok(committed.doc_hash().to_hex())
    }

    pub fn validate_wal_envelope_cbor(bytes: &[u8]) -> Result<Vec<u8>, KernelAbiError> {
        let env = WalEnvelope::decode_cbor(bytes)?;
        Ok(env.doc_hash().as_bytes().to_vec())
    }

    pub(crate) fn commit_ops(
        &mut self,
        label: &str,
        ops: Vec<KernelOp>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        self.tx_seq = self.tx_seq.wrapping_add(1);
        let tx_id = TransactionId::try_new(&format!("tx_{}", self.tx_seq))?;
        let prov = TransactionProvenance::try_new(TransactionActor::Human, label, None, None)?;
        let base_rev = self.history.committed_snapshot().snapshot_rev();
        let tx = Transaction::try_new(tx_id, base_rev, ops, prov)?;
        let envelope = self.history.commit_transaction(tx)?;
        Ok(envelope.encode_cbor()?)
    }

    #[must_use]
    pub fn committed_snapshot(&self) -> &TimelineSnapshot {
        self.history.committed_snapshot()
    }

    pub fn snapshot_rev(&self) -> Result<f64, KernelAbiError> {
        u64_to_js_f64(self.committed_snapshot().snapshot_rev())
    }

    #[must_use]
    pub fn doc_hash_hex(&self) -> String {
        self.history.committed_doc_hash().to_hex()
    }

    pub fn duration_flicks(&self) -> Result<f64, KernelAbiError> {
        i64_to_js_f64(self.committed_snapshot().duration_flicks().as_i64())
    }

    #[must_use]
    pub fn track_count(&self) -> u32 {
        u32::try_from(self.committed_snapshot().track_count()).unwrap_or(u32::MAX)
    }

    #[must_use]
    pub fn total_item_count(&self) -> u32 {
        u32::try_from(self.committed_snapshot().total_item_count()).unwrap_or(u32::MAX)
    }

    pub fn canonical_snapshot_cbor(&self) -> Result<Vec<u8>, KernelAbiError> {
        Ok(canonical_snapshot_cbor(self.committed_snapshot())?)
    }

    pub fn undo(&mut self) -> bool {
        self.history.undo().is_some()
    }

    pub fn redo(&mut self) -> bool {
        self.history.redo().is_some()
    }

    #[must_use]
    pub fn can_undo(&self) -> bool {
        self.history.can_undo()
    }

    #[must_use]
    pub fn can_redo(&self) -> bool {
        self.history.can_redo()
    }

    #[must_use]
    pub fn undo_depth(&self) -> u32 {
        u32::try_from(self.history.undo_depth()).unwrap_or(u32::MAX)
    }

    #[must_use]
    pub fn redo_depth(&self) -> u32 {
        u32::try_from(self.history.redo_depth()).unwrap_or(u32::MAX)
    }

    pub fn apply_ops_cbor(&mut self, bytes: &[u8], label: &str) -> Result<Vec<u8>, KernelAbiError> {
        let ops = decode_ops_cbor(bytes)?;
        if ops.is_empty() {
            return Err(KernelAbiError::invalid("ops_cbor must not be empty"));
        }
        self.commit_ops(label, ops)
    }

    pub fn sync_index(&mut self) -> u32 {
        let stats = self.index.sync(self.history.committed_snapshot());
        u32::try_from(stats.rebuilt_tracks()).unwrap_or(u32::MAX)
    }

    pub fn query_frame_plan_flat(
        &mut self,
        playhead_flicks: f64,
    ) -> Result<Vec<u32>, KernelAbiError> {
        let ph = f64_to_non_neg_flicks(playhead_flicks)?;
        let _ = self.index.sync(self.history.committed_snapshot());
        self.index.query_frame_plan(ph, &mut self.frame_buf);
        let hits = self.frame_buf.hits();
        let mut out = Vec::with_capacity(hits.len() * 4);
        for h in hits {
            out.push(u32::from(h.track_index()));
            out.push(h.item_index());
            out.push(track_kind_code(h.track_kind()));
            out.push(u32::from(h.track_muted()) | (u32::from(h.is_gap()) << 1));
        }
        Ok(out)
    }

    pub fn query_range_flat(
        &mut self,
        start_flicks: f64,
        end_flicks: f64,
    ) -> Result<Vec<u32>, KernelAbiError> {
        let s = f64_to_non_neg_flicks(start_flicks)?;
        let e = f64_to_non_neg_flicks(end_flicks)?;
        let _ = self.index.sync(self.history.committed_snapshot());
        self.index.query_range(s, e, &mut self.frame_buf);
        let hits = self.frame_buf.hits();
        let mut out = Vec::with_capacity(hits.len() * 4);
        for h in hits {
            out.push(u32::from(h.track_index()));
            out.push(h.item_index());
            out.push(track_kind_code(h.track_kind()));
            out.push(u32::from(h.track_muted()) | (u32::from(h.is_gap()) << 1));
        }
        Ok(out)
    }

    pub fn evaluate_clip_wgsl_matrix(&self, clip_id: &str) -> Result<Vec<f32>, KernelAbiError> {
        let id = ClipId::try_new(clip_id)?;
        let snap = self.committed_snapshot();
        let (_, item) = snap
            .find_item(&id)
            .ok_or(crate::model::StoreError::ItemNotFound)?;
        let clip = item
            .as_clip()
            .ok_or(crate::model::StoreError::ExpectedClipFoundGap)?;
        let Some(plan) = evaluate_clip_spatial(snap.config(), clip)? else {
            return Ok(Vec::new());
        };
        Ok(plan.unit_quad_to_ndc().try_to_wgsl_padded_f32()?.to_vec())
    }

    pub fn verify_stage1_flat(
        &mut self,
        input: Stage1FlatInput<'_>,
    ) -> Result<Vec<u32>, KernelAbiError> {
        let (cfg, loudness) = parse_stage1_config_and_loudness(
            input.safe_and_thresholds_f64,
            input.flags_u32,
            input.loudness_and_pause_f64,
        )?;
        let snap = self.history.committed_snapshot();
        let caption_boxes = parse_caption_boxes_u32(snap, input.caption_boxes_u32)?;
        let luma_frames = parse_luma_inputs(
            input.luma_summaries_f64,
            input.luma_sample_timestamps_f64,
            input.luma_sample_counts_u32,
            input.luma_samples_f32,
        )?;
        let verify_in = Stage1VerifyInput {
            caption_boxes: &caption_boxes,
            luma_frames: &luma_frames,
            loudness,
            av_sync_probes: &[],
            dramatic_beat_clip_ids: &[],
        };
        let report = verify_stage1_with_index(snap, &mut self.index, &cfg, &verify_in);
        let (flat_u32, metrics_f64) = encode_stage1_report(&report);
        self.last_verify_metrics = metrics_f64;
        Ok(flat_u32)
    }

    #[must_use]
    pub fn last_verify_metrics_f64(&self) -> Vec<f64> {
        self.last_verify_metrics.clone()
    }
}
