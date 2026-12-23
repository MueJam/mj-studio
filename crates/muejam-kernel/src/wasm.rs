mod cbor_decode;
mod cbor_decode_payload;
mod codec;
mod session;
mod session_ops;

use wasm_bindgen::prelude::*;

pub use cbor_decode::{decode_ops_cbor, decode_snapshot_cbor};
pub use codec::KernelAbiError;
pub use session::{KernelSession, Stage1FlatInput};
pub use session_ops::{AudioInsertSpec, CaptionInsertSpec, VideoInsertSpec};

fn err_to_js(err: KernelAbiError) -> JsValue {
    JsValue::from_str(&err.to_string())
}

/// Thin `#[wasm_bindgen]` wrapper over `KernelSession` using `f64` (`int53`) Flicks & flat typed arrays.
#[wasm_bindgen]
pub struct WasmTimelineKernel {
    inner: KernelSession,
}

#[wasm_bindgen]
impl WasmTimelineKernel {
    #[wasm_bindgen(constructor)]
    pub fn new(
        width_px: u32,
        height_px: u32,
        fps_num: u32,
        fps_den: u32,
        color_space_code: u32,
        audio_sample_rate_hz: u32,
    ) -> Result<Self, JsValue> {
        let inner = KernelSession::try_new(
            width_px,
            height_px,
            fps_num,
            fps_den,
            color_space_code,
            audio_sample_rate_hz,
        )
        .map_err(err_to_js)?;
        Ok(Self { inner })
    }

    pub fn from_snapshot_cbor(bytes: &[u8]) -> Result<Self, JsValue> {
        let inner = KernelSession::from_snapshot_cbor(bytes).map_err(err_to_js)?;
        Ok(Self { inner })
    }

    pub fn fork_slice(&self) -> Result<Self, JsValue> {
        let inner = self.inner.fork_slice().map_err(err_to_js)?;
        Ok(Self { inner })
    }

    pub fn replay_wal_envelope_cbor(&mut self, bytes: &[u8]) -> Result<String, JsValue> {
        self.inner
            .replay_wal_envelope_cbor(bytes)
            .map_err(err_to_js)
    }

    pub fn validate_wal_envelope_cbor(bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        KernelSession::validate_wal_envelope_cbor(bytes).map_err(err_to_js)
    }

    pub fn snapshot_rev(&self) -> Result<f64, JsValue> {
        self.inner.snapshot_rev().map_err(err_to_js)
    }

    #[must_use]
    pub fn doc_hash_hex(&self) -> String {
        self.inner.doc_hash_hex()
    }

    pub fn duration_flicks(&self) -> Result<f64, JsValue> {
        self.inner.duration_flicks().map_err(err_to_js)
    }

    #[must_use]
    pub fn track_count(&self) -> u32 {
        self.inner.track_count()
    }

    #[must_use]
    pub fn total_item_count(&self) -> u32 {
        self.inner.total_item_count()
    }

    pub fn canonical_snapshot_cbor(&self) -> Result<Vec<u8>, JsValue> {
        self.inner.canonical_snapshot_cbor().map_err(err_to_js)
    }

    pub fn undo(&mut self) -> bool {
        self.inner.undo()
    }

    pub fn redo(&mut self) -> bool {
        self.inner.redo()
    }

    #[must_use]
    pub fn can_undo(&self) -> bool {
        self.inner.can_undo()
    }

    #[must_use]
    pub fn can_redo(&self) -> bool {
        self.inner.can_redo()
    }

    #[must_use]
    pub fn undo_depth(&self) -> u32 {
        self.inner.undo_depth()
    }

    #[must_use]
    pub fn redo_depth(&self) -> u32 {
        self.inner.redo_depth()
    }

    pub fn sync_index(&mut self) -> u32 {
        self.inner.sync_index()
    }

    pub fn query_frame_plan_flat(&mut self, playhead_flicks: f64) -> Result<Vec<u32>, JsValue> {
        self.inner
            .query_frame_plan_flat(playhead_flicks)
            .map_err(err_to_js)
    }

    pub fn query_range_flat(
        &mut self,
        start_flicks: f64,
        end_flicks: f64,
    ) -> Result<Vec<u32>, JsValue> {
        self.inner
            .query_range_flat(start_flicks, end_flicks)
            .map_err(err_to_js)
    }

    pub fn evaluate_clip_wgsl_matrix(&self, clip_id: &str) -> Result<Vec<f32>, JsValue> {
        self.inner
            .evaluate_clip_wgsl_matrix(clip_id)
            .map_err(err_to_js)
    }

    pub fn add_track(
        &mut self,
        track_id: &str,
        kind_code: u32,
        name: &str,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .add_track(track_id, kind_code, name)
            .map_err(err_to_js)
    }

    pub fn set_track_state(
        &mut self,
        track_id: &str,
        muted: Option<bool>,
        locked: Option<bool>,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_track_state(track_id, muted, locked)
            .map_err(err_to_js)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn insert_video_clip(
        &mut self,
        track_id: &str,
        clip_id: &str,
        asset_sha256: &str,
        start_flicks: f64,
        duration_flicks: f64,
        source_in_flicks: f64,
        speed: f64,
        master_width_px: u32,
        master_height_px: u32,
        color_space_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .insert_video_clip(VideoInsertSpec {
                track_id,
                clip_id,
                asset_sha256,
                start_flicks,
                duration_flicks,
                source_in_flicks,
                speed,
                master_width_px,
                master_height_px,
                color_space_code,
            })
            .map_err(err_to_js)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn insert_audio_clip(
        &mut self,
        track_id: &str,
        clip_id: &str,
        asset_sha256: &str,
        start_flicks: f64,
        duration_flicks: f64,
        source_in_flicks: f64,
        speed: f64,
        sample_rate_hz: u32,
        gain_linear: f64,
        role_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .insert_audio_clip(AudioInsertSpec {
                track_id,
                clip_id,
                asset_sha256,
                start_flicks,
                duration_flicks,
                source_in_flicks,
                speed,
                sample_rate_hz,
                gain_linear,
                role_code,
            })
            .map_err(err_to_js)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn insert_caption_clip(
        &mut self,
        track_id: &str,
        clip_id: &str,
        text: &str,
        font_family: &str,
        font_size_px: f32,
        start_flicks: f64,
        duration_flicks: f64,
        anchor_parent_id: Option<String>,
        anchor_source_pts_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .insert_caption_clip(CaptionInsertSpec {
                track_id,
                clip_id,
                text,
                font_family,
                font_size_px,
                start_flicks,
                duration_flicks,
                anchor_parent_id: anchor_parent_id.as_deref(),
                anchor_source_pts_flicks,
            })
            .map_err(err_to_js)
    }

    pub fn insert_gap(
        &mut self,
        track_id: &str,
        gap_id: &str,
        start_flicks: f64,
        duration_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .insert_gap(track_id, gap_id, start_flicks, duration_flicks)
            .map_err(err_to_js)
    }

    pub fn ripple_delete(
        &mut self,
        track_id: &str,
        item_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .ripple_delete(track_id, item_id, policy_code)
            .map_err(err_to_js)
    }

    pub fn ripple_move(
        &mut self,
        track_id: &str,
        item_id: &str,
        target_index: u32,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .ripple_move(track_id, item_id, target_index, policy_code)
            .map_err(err_to_js)
    }

    pub fn ripple_trim(
        &mut self,
        track_id: &str,
        item_id: &str,
        new_duration_flicks: f64,
        new_source_in_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .ripple_trim(
                track_id,
                item_id,
                new_duration_flicks,
                new_source_in_flicks,
                policy_code,
            )
            .map_err(err_to_js)
    }

    pub fn ripple_split(
        &mut self,
        track_id: &str,
        item_id: &str,
        split_at_flicks: f64,
        right_item_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .ripple_split(
                track_id,
                item_id,
                split_at_flicks,
                right_item_id,
                policy_code,
            )
            .map_err(err_to_js)
    }

    pub fn replace_clip_with_gap(
        &mut self,
        track_id: &str,
        clip_id: &str,
        gap_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .replace_clip_with_gap(track_id, clip_id, gap_id, policy_code)
            .map_err(err_to_js)
    }

    pub fn reconcile_anchors(&mut self, policy_code: u32) -> Result<Vec<u8>, JsValue> {
        self.inner.reconcile_anchors(policy_code).map_err(err_to_js)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn verify_stage1_flat(
        &mut self,
        safe_and_thresholds_f64: &[f64],
        flags_u32: u32,
        loudness_and_pause_f64: &[f64],
        caption_boxes_u32: &[u32],
        luma_summaries_f64: &[f64],
        luma_sample_timestamps_f64: &[f64],
        luma_sample_counts_u32: &[u32],
        luma_samples_f32: &[f32],
    ) -> Result<Vec<u32>, JsValue> {
        self.inner
            .verify_stage1_flat(Stage1FlatInput {
                safe_and_thresholds_f64,
                flags_u32,
                loudness_and_pause_f64,
                caption_boxes_u32,
                luma_summaries_f64,
                luma_sample_timestamps_f64,
                luma_sample_counts_u32,
                luma_samples_f32,
            })
            .map_err(err_to_js)
    }

    #[must_use]
    pub fn last_verify_metrics_f64(&self) -> Vec<f64> {
        self.inner.last_verify_metrics_f64()
    }
}
