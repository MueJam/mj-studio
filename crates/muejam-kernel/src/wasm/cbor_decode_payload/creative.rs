use crate::hash::HashError;
use crate::hash::cbor::CborReader;
use crate::model::{
    ClipCreativeMeta, ClipEffect, ClipKeyframe, ClipTransition, KeyframeEasing, KeyframeProperty,
    MAX_CLIP_EFFECTS, MAX_CLIP_KEYFRAMES, TransitionKind,
};
use crate::time::{DurationFlicks, NonNegativeFlicks};

use super::super::codec::KernelAbiError;

fn req<T>(opt: Option<T>, field: &'static str) -> Result<T, HashError> {
    opt.ok_or(HashError::MissingRequiredField { field })
}

fn read_non_neg(
    r: &mut CborReader<'_>,
    field: &'static str,
) -> Result<NonNegativeFlicks, HashError> {
    NonNegativeFlicks::try_new(r.read_i64(field)?)
        .map_err(|_| HashError::InvalidFieldValue { field })
}

fn read_dur(r: &mut CborReader<'_>, field: &'static str) -> Result<DurationFlicks, HashError> {
    DurationFlicks::try_new(r.read_i64(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

fn decode_transition(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<ClipTransition, KernelAbiError> {
    let len = r.read_map_len("transition")?;
    let mut prev: Option<&[u8]> = None;
    let (mut kind, mut dur) = (None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("transition_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "kind" => {
                let raw = r.read_text("kind")?;
                kind = Some(
                    TransitionKind::from_str_id(raw)
                        .ok_or(HashError::InvalidFieldValue { field: "kind" })?,
                );
            }
            "duration_flicks" => dur = Some(read_dur(r, "duration_flicks")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    Ok(ClipTransition::new(
        req(kind, "kind")?,
        req(dur, "duration_flicks")?,
    ))
}

fn decode_effects(r: &mut CborReader<'_>, depth: usize) -> Result<Vec<ClipEffect>, KernelAbiError> {
    let count = r.read_array_len("effects")?;
    if count > MAX_CLIP_EFFECTS {
        return Err(HashError::MaxItemsExceeded {
            max: MAX_CLIP_EFFECTS,
        }
        .into());
    }
    let mut effects = Vec::with_capacity(count);
    for _ in 0..count {
        effects.push(decode_single_effect(r, depth + 1)?);
    }
    Ok(effects)
}

fn decode_single_effect(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<ClipEffect, KernelAbiError> {
    let len = r.read_map_len("effect")?;
    let mut prev: Option<&[u8]> = None;
    let (mut effect_id, mut intensity) = (None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("effect_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "effect_id" => effect_id = Some(r.read_text("effect_id")?.to_owned()),
            "intensity_norm" => intensity = Some(r.read_f64("intensity_norm")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    Ok(ClipEffect::try_new(
        &req(effect_id, "effect_id")?,
        req(intensity, "intensity_norm")?,
    )?)
}

fn decode_keyframes(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<Vec<ClipKeyframe>, KernelAbiError> {
    let count = r.read_array_len("keyframes")?;
    if count > MAX_CLIP_KEYFRAMES {
        return Err(HashError::MaxItemsExceeded {
            max: MAX_CLIP_KEYFRAMES,
        }
        .into());
    }
    let mut keyframes = Vec::with_capacity(count);
    for _ in 0..count {
        keyframes.push(decode_single_keyframe(r, depth + 1)?);
    }
    Ok(keyframes)
}

fn decode_single_keyframe(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<ClipKeyframe, KernelAbiError> {
    let len = r.read_map_len("keyframe")?;
    let mut prev: Option<&[u8]> = None;
    let (mut value, mut easing, mut prop, mut offset) = (None, None, None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("keyframe_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "value" => value = Some(r.read_f64("value")?),
            "easing" => {
                let raw = r.read_text("easing")?;
                easing = Some(
                    KeyframeEasing::from_str_id(raw)
                        .ok_or(HashError::InvalidFieldValue { field: "easing" })?,
                );
            }
            "property" => {
                let raw = r.read_text("property")?;
                prop = Some(
                    KeyframeProperty::from_str_id(raw)
                        .ok_or(HashError::InvalidFieldValue { field: "property" })?,
                );
            }
            "offset_flicks" => offset = Some(read_non_neg(r, "offset_flicks")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    Ok(ClipKeyframe::try_new(
        req(offset, "offset_flicks")?,
        req(prop, "property")?,
        req(value, "value")?,
        req(easing, "easing")?,
    )?)
}

pub(super) fn decode_creative_meta(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<ClipCreativeMeta, KernelAbiError> {
    let len = r.read_map_len("creative")?;
    let mut prev: Option<&[u8]> = None;
    let mut fade_in = NonNegativeFlicks::ZERO;
    let mut fade_out = NonNegativeFlicks::ZERO;
    let (mut tr_in, mut tr_out) = (None, None);
    let (mut effects, mut keyframes) = (Vec::new(), Vec::new());
    let mut component_id: Option<String> = None;

    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("creative_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "effects" => effects = decode_effects(r, depth + 1)?,
            "keyframes" => keyframes = decode_keyframes(r, depth + 1)?,
            "component_id" => component_id = Some(r.read_text("component_id")?.to_owned()),
            "transition_in" => tr_in = Some(decode_transition(r, depth + 1)?),
            "fade_in_flicks" => fade_in = read_non_neg(r, "fade_in_flicks")?,
            "transition_out" => tr_out = Some(decode_transition(r, depth + 1)?),
            "fade_out_flicks" => fade_out = read_non_neg(r, "fade_out_flicks")?,
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }

    Ok(ClipCreativeMeta::try_new(
        fade_in,
        fade_out,
        tr_in,
        tr_out,
        effects,
        keyframes,
        component_id.as_deref(),
    )?)
}
