mod abi_mutations;
mod cbor_decode;
mod cbor_decode_ops;
mod cbor_decode_payload;
mod codec;
mod session;
mod session_free_mutations;
mod session_ops;
mod session_prop_mutations;

use wasm_bindgen::prelude::*;

pub use cbor_decode::decode_snapshot_cbor;
pub use cbor_decode_ops::decode_ops_cbor;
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
