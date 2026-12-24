mod creative;

use crate::anchor::{compile_anchored_clip_update_op, plan_reconcile_anchors};
use crate::history::KernelOp;
use crate::model::{
    Clip, ClipId, ContentAnchor, GainLinear, SpatialTransform, SpatialTransformSpec,
    SpeedMultiplier, StoreError, TrackId, TrackKind,
};

use super::codec::{
    KernelAbiError, code_to_fit_mode, code_to_orphan_policy, f64_to_non_neg_flicks,
};
use super::session::KernelSession;

impl KernelSession {
    pub fn set_clip_transform(
        &mut self,
        clip_id: &str,
        transform_f64: &[f64],
        fit_mode_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        if transform_f64.len() != 8 {
            return Err(KernelAbiError::invalid("transform_f64 must have length 8"));
        }
        let cid = ClipId::try_new(clip_id)?;
        let transform = SpatialTransform::try_new(SpatialTransformSpec {
            position_x_norm: transform_f64[0],
            position_y_norm: transform_f64[1],
            anchor_x_norm: transform_f64[2],
            anchor_y_norm: transform_f64[3],
            scale_x: transform_f64[4],
            scale_y: transform_f64[5],
            rotation_rad: transform_f64[6],
            opacity_norm: transform_f64[7],
            fit_mode: code_to_fit_mode(fit_mode_code)?,
        })?;
        let snapshot = self.history.committed_snapshot();
        let (track_id_ref, clip_ref) = Self::find_clip_parts(snapshot, &cid)?;
        let track_id = track_id_ref.clone();
        let clip = clip_ref.clone();
        let payload = clip
            .payload()
            .with_transform(transform)
            .ok_or_else(|| KernelAbiError::invalid("clip payload does not support transforms"))?;
        self.commit_update_clip_payload("set_clip_transform", &track_id, &clip, payload)
    }

    pub fn set_clip_speed(
        &mut self,
        clip_id: &str,
        speed_multiplier: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let speed = SpeedMultiplier::try_new(speed_multiplier)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id, clip) = Self::find_clip_parts(snapshot, &cid)?;
        let payload = clip
            .payload()
            .with_speed(speed)
            .ok_or_else(|| KernelAbiError::invalid("clip payload does not support speed"))?;
        let updated = Clip::try_new(
            clip.clip_id().clone(),
            clip.start_flicks(),
            clip.duration_flicks(),
            payload,
            clip.anchor().cloned(),
        )?
        .with_creative(clip.creative().clone());
        let Some(op) = compile_anchored_clip_update_op(
            snapshot,
            track_id,
            updated,
            crate::model::OrphanAnchorPolicy::Detach,
        )?
        else {
            return Ok(Vec::new());
        };
        self.commit_ops("set_clip_speed", vec![op])
    }

    pub fn set_clip_gain(
        &mut self,
        clip_id: &str,
        gain_linear: f64,
        audio_muted: Option<bool>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let gain = GainLinear::try_new(gain_linear)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id_ref, clip_ref) = Self::find_clip_parts(snapshot, &cid)?;
        let track_id = track_id_ref.clone();
        let clip = clip_ref.clone();
        let payload = clip
            .payload()
            .with_gain(gain, audio_muted)
            .ok_or_else(|| KernelAbiError::invalid("clip payload does not support gain"))?;
        self.commit_update_clip_payload("set_clip_gain", &track_id, &clip, payload)
    }

    pub fn set_clip_caption_text(
        &mut self,
        clip_id: &str,
        text: &str,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id_ref, clip_ref) = Self::find_clip_parts(snapshot, &cid)?;
        let track_id = track_id_ref.clone();
        let clip = clip_ref.clone();
        let payload = clip
            .payload()
            .with_caption_text(text)?
            .ok_or_else(|| KernelAbiError::invalid("clip payload is not a caption"))?;
        self.commit_update_clip_payload("set_clip_caption_text", &track_id, &clip, payload)
    }

    pub fn set_clip_caption_style(
        &mut self,
        clip_id: &str,
        font_family: &str,
        font_size_px: f32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id_ref, clip_ref) = Self::find_clip_parts(snapshot, &cid)?;
        let track_id = track_id_ref.clone();
        let clip = clip_ref.clone();
        let payload = clip
            .payload()
            .with_caption_style(font_family, font_size_px)?
            .ok_or_else(|| KernelAbiError::invalid("clip payload is not a caption"))?;
        self.commit_update_clip_payload("set_clip_caption_style", &track_id, &clip, payload)
    }

    pub fn duplicate_clip(
        &mut self,
        clip_id: &str,
        new_clip_id: &str,
        target_track_id: &str,
        start_flicks: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let new_id = ClipId::try_new(new_clip_id)?;
        let tid = TrackId::try_new(target_track_id)?;
        let start = f64_to_non_neg_flicks(start_flicks)?;
        let snapshot = self.history.committed_snapshot();
        let (_, source) = Self::find_clip_parts(snapshot, &cid)?;
        let target = snapshot.track(&tid).ok_or(StoreError::TrackNotFound)?;
        let anchor = if target.kind() == TrackKind::Main {
            None
        } else {
            source.anchor().cloned()
        };
        let copy = Clip::try_new(
            new_id,
            start,
            source.duration_flicks(),
            source.payload().clone(),
            anchor,
        )?
        .with_creative(source.creative().clone());
        self.commit_ops(
            "duplicate_clip",
            vec![KernelOp::InsertClip {
                track_id: tid,
                clip: copy,
            }],
        )
    }

    pub fn set_clip_anchor(
        &mut self,
        clip_id: &str,
        parent_clip_id: Option<&str>,
        source_pts_flicks: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id, clip) = Self::find_clip_parts(snapshot, &cid)?;
        let anchor = match parent_clip_id {
            Some(parent) => Some(ContentAnchor::new(
                ClipId::try_new(parent)?,
                f64_to_non_neg_flicks(source_pts_flicks)?,
            )),
            None => None,
        };
        let updated = Clip::try_new(
            clip.clip_id().clone(),
            clip.start_flicks(),
            clip.duration_flicks(),
            clip.payload().clone(),
            anchor,
        )?
        .with_creative(clip.creative().clone());
        self.commit_ops(
            "set_clip_anchor",
            vec![KernelOp::UpdateClip {
                track_id: track_id.clone(),
                clip: updated,
            }],
        )
    }

    pub fn remove_track(&mut self, track_id: &str) -> Result<Vec<u8>, KernelAbiError> {
        let tid = TrackId::try_new(track_id)?;
        let snapshot = self.history.committed_snapshot();
        let track = snapshot.track(&tid).ok_or(StoreError::TrackNotFound)?;
        if track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid("cannot remove the Main track"));
        }
        let _ = snapshot.remove_track(&tid)?;
        self.commit_ops(
            "remove_track",
            vec![KernelOp::RemoveTrack { track_id: tid }],
        )
    }

    pub fn reconcile_anchors(&mut self, policy_code: u32) -> Result<Vec<u8>, KernelAbiError> {
        let policy = code_to_orphan_policy(policy_code)?;
        let plan = plan_reconcile_anchors(self.history.committed_snapshot(), policy)?;
        let Some(op) = plan.to_kernel_op() else {
            return Ok(Vec::new());
        };
        self.commit_ops("reconcile_anchors", vec![op])
    }
}
