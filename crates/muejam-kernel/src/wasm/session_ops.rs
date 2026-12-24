use super::codec::{
    KernelAbiError, code_to_audio_role, code_to_color_space, code_to_orphan_policy,
    code_to_track_kind, f64_to_dur_flicks, f64_to_non_neg_flicks, non_zero_u32,
};
use super::session::KernelSession;
use crate::anchor::compile_anchored_ripple_op;
use crate::history::KernelOp;
use crate::model::{
    AssetSha256, AudioPayload, CaptionPayload, Clip, ClipId, ContentAnchor, FitMode, GainLinear,
    Gap, MediaPayload, SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError,
    TrackId, VideoPayload, VideoPayloadSpec,
};
use crate::ripple::RippleEdit;

/// Flat descriptor for inserting a `Video` clip across the WASM/ABI boundary.
#[derive(Copy, Clone, Debug)]
pub struct VideoInsertSpec<'a> {
    pub track_id: &'a str,
    pub clip_id: &'a str,
    pub asset_sha256: &'a str,
    pub start_flicks: f64,
    pub duration_flicks: f64,
    pub source_in_flicks: f64,
    pub speed: f64,
    pub master_width_px: u32,
    pub master_height_px: u32,
    pub color_space_code: u32,
}

/// Flat descriptor for inserting an `Audio` clip across the WASM/ABI boundary.
#[derive(Copy, Clone, Debug)]
pub struct AudioInsertSpec<'a> {
    pub track_id: &'a str,
    pub clip_id: &'a str,
    pub asset_sha256: &'a str,
    pub start_flicks: f64,
    pub duration_flicks: f64,
    pub source_in_flicks: f64,
    pub speed: f64,
    pub sample_rate_hz: u32,
    pub gain_linear: f64,
    pub role_code: u32,
}

/// Flat descriptor for inserting a `Caption` clip across the WASM/ABI boundary.
#[derive(Copy, Clone, Debug)]
pub struct CaptionInsertSpec<'a> {
    pub track_id: &'a str,
    pub clip_id: &'a str,
    pub text: &'a str,
    pub font_family: &'a str,
    pub font_size_px: f32,
    pub start_flicks: f64,
    pub duration_flicks: f64,
    pub anchor_parent_id: Option<&'a str>,
    pub anchor_source_pts_flicks: f64,
}

impl KernelSession {
    pub fn add_track(
        &mut self,
        track_id: &str,
        kind_code: u32,
        name: &str,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let op = KernelOp::AddTrack {
            track_id: TrackId::try_new(track_id)?,
            kind: code_to_track_kind(kind_code)?,
            name: std::sync::Arc::from(name),
        };
        self.commit_ops("add_track", vec![op])
    }

    pub fn set_track_state(
        &mut self,
        track_id: &str,
        muted: Option<bool>,
        locked: Option<bool>,
        hidden: Option<bool>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let op = KernelOp::SetTrackState {
            track_id: TrackId::try_new(track_id)?,
            muted,
            locked,
            hidden,
        };
        self.commit_ops("set_track_state", vec![op])
    }

    pub fn insert_video_clip(
        &mut self,
        spec: VideoInsertSpec<'_>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
            asset_sha256: AssetSha256::try_new(spec.asset_sha256)?,
            master_width_px: non_zero_u32(spec.master_width_px, "master_width_px")?,
            master_height_px: non_zero_u32(spec.master_height_px, "master_height_px")?,
            color_space: code_to_color_space(spec.color_space_code)?,
            source_in_flicks: f64_to_non_neg_flicks(spec.source_in_flicks)?,
            speed: SpeedMultiplier::try_new(spec.speed)?,
            transform: SpatialTransform::identity(),
            has_embedded_audio: true,
            gain_linear: GainLinear::UNITY,
            audio_muted: false,
        }));
        let clip = Clip::try_new(
            ClipId::try_new(spec.clip_id)?,
            f64_to_non_neg_flicks(spec.start_flicks)?,
            f64_to_dur_flicks(spec.duration_flicks)?,
            payload,
            None,
        )?;
        let op = KernelOp::InsertClip {
            track_id: TrackId::try_new(spec.track_id)?,
            clip,
        };
        self.commit_ops("insert_video_clip", vec![op])
    }

    pub fn insert_audio_clip(
        &mut self,
        spec: AudioInsertSpec<'_>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let payload = MediaPayload::Audio(AudioPayload::new(
            AssetSha256::try_new(spec.asset_sha256)?,
            non_zero_u32(spec.sample_rate_hz, "sample_rate_hz")?,
            f64_to_non_neg_flicks(spec.source_in_flicks)?,
            SpeedMultiplier::try_new(spec.speed)?,
            GainLinear::try_new(spec.gain_linear)?,
            code_to_audio_role(spec.role_code)?,
        ));
        let clip = Clip::try_new(
            ClipId::try_new(spec.clip_id)?,
            f64_to_non_neg_flicks(spec.start_flicks)?,
            f64_to_dur_flicks(spec.duration_flicks)?,
            payload,
            None,
        )?;
        let op = KernelOp::InsertClip {
            track_id: TrackId::try_new(spec.track_id)?,
            clip,
        };
        self.commit_ops("insert_audio_clip", vec![op])
    }

    pub fn insert_caption_clip(
        &mut self,
        spec: CaptionInsertSpec<'_>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let tf = SpatialTransform::try_new(SpatialTransformSpec {
            fit_mode: FitMode::Native,
            ..SpatialTransformSpec::identity()
        })?;
        let payload = MediaPayload::Caption(CaptionPayload::try_new(
            spec.text,
            spec.font_family,
            spec.font_size_px,
            tf,
        )?);
        let anchor = match spec.anchor_parent_id {
            Some(pid) => Some(ContentAnchor::new(
                ClipId::try_new(pid)?,
                f64_to_non_neg_flicks(spec.anchor_source_pts_flicks)?,
            )),
            None => None,
        };
        let clip = Clip::try_new(
            ClipId::try_new(spec.clip_id)?,
            f64_to_non_neg_flicks(spec.start_flicks)?,
            f64_to_dur_flicks(spec.duration_flicks)?,
            payload,
            anchor,
        )?;
        let op = KernelOp::InsertClip {
            track_id: TrackId::try_new(spec.track_id)?,
            clip,
        };
        self.commit_ops("insert_caption_clip", vec![op])
    }

    pub fn insert_gap(
        &mut self,
        track_id: &str,
        gap_id: &str,
        start_flicks: f64,
        duration_flicks: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let gap = Gap::try_new(
            ClipId::try_new(gap_id)?,
            f64_to_non_neg_flicks(start_flicks)?,
            f64_to_dur_flicks(duration_flicks)?,
        )?;
        let op = KernelOp::InsertGap {
            track_id: TrackId::try_new(track_id)?,
            gap,
        };
        self.commit_ops("insert_gap", vec![op])
    }

    fn commit_anchored_ripple(
        &mut self,
        label: &str,
        edit: &RippleEdit,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let policy = code_to_orphan_policy(policy_code)?;
        let Some(op) = compile_anchored_ripple_op(self.history.committed_snapshot(), edit, policy)?
        else {
            return Ok(Vec::new());
        };
        self.commit_ops(label, vec![op])
    }

    pub fn ripple_delete(
        &mut self,
        track_id: &str,
        item_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let edit = RippleEdit::DeleteItem {
            track_id: TrackId::try_new(track_id)?,
            item_id: ClipId::try_new(item_id)?,
        };
        self.commit_anchored_ripple("ripple_delete", &edit, policy_code)
    }

    pub fn ripple_move(
        &mut self,
        track_id: &str,
        item_id: &str,
        target_index: u32,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let edit = RippleEdit::MoveItem {
            track_id: TrackId::try_new(track_id)?,
            item_id: ClipId::try_new(item_id)?,
            target_index: usize::try_from(target_index)
                .map_err(|_| KernelAbiError::invalid("target_index overflow"))?,
        };
        self.commit_anchored_ripple("ripple_move", &edit, policy_code)
    }

    pub fn ripple_trim(
        &mut self,
        track_id: &str,
        item_id: &str,
        new_duration_flicks: f64,
        new_source_in_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let src_in = if new_source_in_flicks.is_nan() {
            None
        } else {
            Some(f64_to_non_neg_flicks(new_source_in_flicks)?)
        };
        let edit = RippleEdit::TrimOrExtendItem {
            track_id: TrackId::try_new(track_id)?,
            item_id: ClipId::try_new(item_id)?,
            new_duration_flicks: f64_to_dur_flicks(new_duration_flicks)?,
            new_source_in_flicks: src_in,
        };
        self.commit_anchored_ripple("ripple_trim", &edit, policy_code)
    }

    pub fn ripple_split(
        &mut self,
        track_id: &str,
        item_id: &str,
        split_at_flicks: f64,
        right_item_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let edit = RippleEdit::SplitItem {
            track_id: TrackId::try_new(track_id)?,
            item_id: ClipId::try_new(item_id)?,
            split_at_flicks: f64_to_non_neg_flicks(split_at_flicks)?,
            right_item_id: ClipId::try_new(right_item_id)?,
        };
        self.commit_anchored_ripple("ripple_split", &edit, policy_code)
    }

    pub fn replace_clip_with_gap(
        &mut self,
        track_id: &str,
        clip_id: &str,
        gap_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let edit = RippleEdit::ReplaceClipWithGap {
            track_id: TrackId::try_new(track_id)?,
            clip_id: ClipId::try_new(clip_id)?,
            gap_id: ClipId::try_new(gap_id)?,
        };
        self.commit_anchored_ripple("replace_clip_with_gap", &edit, policy_code)
    }

    pub(super) fn find_clip_parts<'a>(
        snapshot: &'a crate::store::TimelineSnapshot,
        clip_id: &ClipId,
    ) -> Result<(&'a TrackId, &'a Clip), KernelAbiError> {
        let (track, item) = snapshot
            .find_item(clip_id)
            .ok_or(StoreError::ItemNotFound)?;
        let clip = item.as_clip().ok_or(StoreError::ExpectedClipFoundGap)?;
        Ok((track.track_id(), clip))
    }

    pub(super) fn commit_anchor_plan(
        &mut self,
        label: &str,
        plan: crate::anchor::AnchorReconciliationPlan,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let Some(op) = plan.to_kernel_op() else {
            return Ok(Vec::new());
        };
        self.commit_ops(label, vec![op])
    }

    pub(super) fn commit_update_clip_payload(
        &mut self,
        label: &str,
        track_id: &TrackId,
        clip: &Clip,
        payload: MediaPayload,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let updated = Clip::try_new(
            clip.clip_id().clone(),
            clip.start_flicks(),
            clip.duration_flicks(),
            payload,
            clip.anchor().cloned(),
        )?
        .with_creative(clip.creative().clone());
        self.commit_ops(
            label,
            vec![KernelOp::UpdateClip {
                track_id: track_id.clone(),
                clip: updated,
            }],
        )
    }
}
