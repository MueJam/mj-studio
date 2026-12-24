use crate::history::KernelOp;
use crate::model::{
    ClipCreativeMeta, ClipEffect, ClipId, ClipKeyframe, ClipTransition, KeyframeEasing,
    KeyframeProperty, MAX_CLIP_EFFECTS, MAX_CLIP_KEYFRAMES, TransitionKind,
};

use super::super::codec::{KernelAbiError, f64_to_dur_flicks, f64_to_non_neg_flicks};
use super::super::session::KernelSession;

impl KernelSession {
    fn commit_creative_update(
        &mut self,
        label: &str,
        clip_id: &str,
        mutate: impl FnOnce(
            &crate::model::Clip,
            &ClipCreativeMeta,
        ) -> Result<ClipCreativeMeta, KernelAbiError>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id_ref, clip_ref) = Self::find_clip_parts(snapshot, &cid)?;
        let track_id = track_id_ref.clone();
        let next_meta = mutate(clip_ref, clip_ref.creative())?;
        let updated = clip_ref.with_creative(next_meta);
        self.commit_ops(
            label,
            vec![KernelOp::UpdateClip {
                track_id,
                clip: updated,
            }],
        )
    }

    pub fn set_clip_fades(
        &mut self,
        clip_id: &str,
        fade_in_flicks: f64,
        fade_out_flicks: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let fade_in = f64_to_non_neg_flicks(fade_in_flicks)?;
        let fade_out = f64_to_non_neg_flicks(fade_out_flicks)?;
        self.commit_creative_update("set_clip_fades", clip_id, |clip, meta| {
            let clip_dur = clip.duration_flicks().as_i64();
            if fade_in.as_i64() > clip_dur || fade_out.as_i64() > clip_dur {
                return Err(KernelAbiError::invalid(
                    "fade duration cannot exceed clip duration_flicks",
                ));
            }
            Ok(meta.with_fades(fade_in, fade_out))
        })
    }

    pub fn set_clip_transition(
        &mut self,
        clip_id: &str,
        edge_code: u32,
        kind_code: Option<u32>,
        duration_flicks: f64,
    ) -> Result<Vec<u8>, KernelAbiError> {
        if edge_code > 1 {
            return Err(KernelAbiError::invalid(
                "edge_code must be 0 (in) or 1 (out)",
            ));
        }
        let transition = match kind_code {
            None => None,
            Some(code) => {
                let kind = TransitionKind::from_code(code).ok_or_else(|| {
                    KernelAbiError::invalid(format!("unknown transition kind code {code}"))
                })?;
                let dur = f64_to_dur_flicks(duration_flicks)?;
                Some(ClipTransition::new(kind, dur))
            }
        };
        self.commit_creative_update("set_clip_transition", clip_id, |clip, meta| {
            if let Some(tr) = transition
                && tr.duration_flicks().as_i64() > clip.duration_flicks().as_i64()
            {
                return Err(KernelAbiError::invalid(
                    "transition duration cannot exceed clip duration_flicks",
                ));
            }
            Ok(if edge_code == 0 {
                meta.with_transition_in(transition)
            } else {
                meta.with_transition_out(transition)
            })
        })
    }

    pub fn set_clip_effects(
        &mut self,
        clip_id: &str,
        effect_ids: &[String],
        intensities_f64: &[f64],
    ) -> Result<Vec<u8>, KernelAbiError> {
        if effect_ids.len() != intensities_f64.len() {
            return Err(KernelAbiError::invalid(
                "effect_ids and intensities_f64 lengths must match",
            ));
        }
        if effect_ids.len() > MAX_CLIP_EFFECTS {
            return Err(KernelAbiError::invalid(format!(
                "effect count {} exceeds MAX_CLIP_EFFECTS ({MAX_CLIP_EFFECTS})",
                effect_ids.len()
            )));
        }
        let mut effects = Vec::with_capacity(effect_ids.len());
        for (id, &intensity) in effect_ids.iter().zip(intensities_f64.iter()) {
            effects.push(ClipEffect::try_new(id, intensity)?);
        }
        self.commit_creative_update("set_clip_effects", clip_id, |_clip, meta| {
            Ok(meta.with_effects(effects)?)
        })
    }

    pub fn set_clip_keyframes(
        &mut self,
        clip_id: &str,
        offsets_f64: &[f64],
        property_codes_u32: &[u32],
        values_f64: &[f64],
        easing_codes_u32: &[u32],
    ) -> Result<Vec<u8>, KernelAbiError> {
        let len = offsets_f64.len();
        if property_codes_u32.len() != len
            || values_f64.len() != len
            || easing_codes_u32.len() != len
        {
            return Err(KernelAbiError::invalid(
                "keyframe flat arrays must all have identical length",
            ));
        }
        if len > MAX_CLIP_KEYFRAMES {
            return Err(KernelAbiError::invalid(format!(
                "keyframe count {len} exceeds MAX_CLIP_KEYFRAMES ({MAX_CLIP_KEYFRAMES})"
            )));
        }
        let mut keyframes = Vec::with_capacity(len);
        for i in 0..len {
            let offset = f64_to_non_neg_flicks(offsets_f64[i])?;
            let prop = KeyframeProperty::from_code(property_codes_u32[i]).ok_or_else(|| {
                KernelAbiError::invalid(format!(
                    "unknown keyframe property code {}",
                    property_codes_u32[i]
                ))
            })?;
            let easing = KeyframeEasing::from_code(easing_codes_u32[i]).ok_or_else(|| {
                KernelAbiError::invalid(format!(
                    "unknown keyframe easing code {}",
                    easing_codes_u32[i]
                ))
            })?;
            keyframes.push(ClipKeyframe::try_new(offset, prop, values_f64[i], easing)?);
        }
        self.commit_creative_update("set_clip_keyframes", clip_id, |clip, meta| {
            let clip_dur = clip.duration_flicks().as_i64();
            for kf in &keyframes {
                if kf.offset_flicks().as_i64() > clip_dur {
                    return Err(KernelAbiError::invalid(
                        "keyframe offset_flicks cannot exceed clip duration_flicks",
                    ));
                }
            }
            Ok(meta.with_keyframes(keyframes)?)
        })
    }

    pub fn set_clip_component(
        &mut self,
        clip_id: &str,
        component_id: Option<&str>,
    ) -> Result<Vec<u8>, KernelAbiError> {
        self.commit_creative_update("set_clip_component", clip_id, |_clip, meta| {
            Ok(meta.with_component_id(component_id)?)
        })
    }
}
