mod creative;

use wasm_bindgen::prelude::*;

use super::session_ops::{AudioInsertSpec, CaptionInsertSpec, VideoInsertSpec};
use super::{WasmTimelineKernel, err_to_js};

#[wasm_bindgen]
impl WasmTimelineKernel {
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
        hidden: Option<bool>,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_track_state(track_id, muted, locked, hidden)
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

    pub fn move_clip_free(
        &mut self,
        clip_id: &str,
        target_track_id: &str,
        start_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .move_clip_free(clip_id, target_track_id, start_flicks, policy_code)
            .map_err(err_to_js)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn trim_clip_free(
        &mut self,
        clip_id: &str,
        start_flicks: f64,
        duration_flicks: f64,
        source_in_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .trim_clip_free(
                clip_id,
                start_flicks,
                duration_flicks,
                source_in_flicks,
                policy_code,
            )
            .map_err(err_to_js)
    }

    pub fn split_clip_free(
        &mut self,
        clip_id: &str,
        split_at_flicks: f64,
        right_clip_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .split_clip_free(clip_id, split_at_flicks, right_clip_id, policy_code)
            .map_err(err_to_js)
    }

    pub fn remove_clip_free(
        &mut self,
        clip_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .remove_clip_free(clip_id, policy_code)
            .map_err(err_to_js)
    }

    pub fn set_clip_transform(
        &mut self,
        clip_id: &str,
        transform_f64: &[f64],
        fit_mode_code: u32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_transform(clip_id, transform_f64, fit_mode_code)
            .map_err(err_to_js)
    }

    pub fn set_clip_speed(
        &mut self,
        clip_id: &str,
        speed_multiplier: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_speed(clip_id, speed_multiplier)
            .map_err(err_to_js)
    }

    pub fn set_clip_gain(
        &mut self,
        clip_id: &str,
        gain_linear: f64,
        audio_muted: Option<bool>,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_gain(clip_id, gain_linear, audio_muted)
            .map_err(err_to_js)
    }

    pub fn set_clip_caption_text(&mut self, clip_id: &str, text: &str) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_caption_text(clip_id, text)
            .map_err(err_to_js)
    }

    pub fn set_clip_caption_style(
        &mut self,
        clip_id: &str,
        font_family: &str,
        font_size_px: f32,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_caption_style(clip_id, font_family, font_size_px)
            .map_err(err_to_js)
    }

    pub fn duplicate_clip(
        &mut self,
        clip_id: &str,
        new_clip_id: &str,
        target_track_id: &str,
        start_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .duplicate_clip(clip_id, new_clip_id, target_track_id, start_flicks)
            .map_err(err_to_js)
    }

    pub fn set_clip_anchor(
        &mut self,
        clip_id: &str,
        parent_clip_id: Option<String>,
        source_pts_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_anchor(clip_id, parent_clip_id.as_deref(), source_pts_flicks)
            .map_err(err_to_js)
    }

    pub fn remove_track(&mut self, track_id: &str) -> Result<Vec<u8>, JsValue> {
        self.inner.remove_track(track_id).map_err(err_to_js)
    }

    pub fn apply_command_cbor(&mut self, ops_cbor: &[u8]) -> Result<Vec<u8>, JsValue> {
        self.inner
            .apply_ops_cbor(ops_cbor, "apply_command_cbor")
            .map_err(err_to_js)
    }
}
