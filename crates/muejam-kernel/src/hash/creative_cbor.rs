use crate::model::{ClipCreativeMeta, ClipEffect, ClipKeyframe, ClipTransition};
use crate::time::NonNegativeFlicks;

use super::cbor::{CborSink, CborWriter};
use super::error::HashError;

/// Writes canonical RFC 8949 §4.2.1 `creative` metadata map omitting all empty/default subfields.
///
/// Key order (length first, then ASCII):
/// `"effects"(7) < "keyframes"(9) < "component_id"(12) < "transition_in"(13)`
/// `< "fade_in_flicks"(14) < "transition_out"(14) < "fade_out_flicks"(15)`.
pub(crate) fn write_creative_meta<S: CborSink>(
    w: &mut CborWriter<S>,
    meta: &ClipCreativeMeta,
) -> Result<(), HashError> {
    let has_effects = !meta.effects().is_empty();
    let has_keyframes = !meta.keyframes().is_empty();
    let has_component = meta.component_id().is_some();
    let has_tr_in = meta.transition_in().is_some();
    let has_fade_in = meta.fade_in_flicks() != NonNegativeFlicks::ZERO;
    let has_tr_out = meta.transition_out().is_some();
    let has_fade_out = meta.fade_out_flicks() != NonNegativeFlicks::ZERO;

    let count = usize::from(has_effects)
        + usize::from(has_keyframes)
        + usize::from(has_component)
        + usize::from(has_tr_in)
        + usize::from(has_fade_in)
        + usize::from(has_tr_out)
        + usize::from(has_fade_out);

    w.write_map_header(count);
    if has_effects {
        w.write_text("effects");
        write_effects(w, meta.effects())?;
    }
    if has_keyframes {
        w.write_text("keyframes");
        write_keyframes(w, meta.keyframes())?;
    }
    if let Some(comp_id) = meta.component_id() {
        w.write_text("component_id");
        w.write_text(comp_id);
    }
    if let Some(tr_in) = meta.transition_in() {
        w.write_text("transition_in");
        write_transition(w, tr_in);
    }
    if has_fade_in {
        w.write_text("fade_in_flicks");
        w.write_i64(meta.fade_in_flicks().as_i64());
    }
    if let Some(tr_out) = meta.transition_out() {
        w.write_text("transition_out");
        write_transition(w, tr_out);
    }
    if has_fade_out {
        w.write_text("fade_out_flicks");
        w.write_i64(meta.fade_out_flicks().as_i64());
    }
    Ok(())
}

fn write_transition<S: CborSink>(w: &mut CborWriter<S>, tr: ClipTransition) {
    // Keys sorted: "kind"(4) < "duration_flicks"(15).
    w.write_map_header(2);
    w.write_text("kind");
    w.write_text(tr.kind().as_str());
    w.write_text("duration_flicks");
    w.write_i64(tr.duration_flicks().as_i64());
}

fn write_effects<S: CborSink>(
    w: &mut CborWriter<S>,
    effects: &[ClipEffect],
) -> Result<(), HashError> {
    w.write_array_header(effects.len());
    for eff in effects {
        // Keys sorted: "effect_id"(9) < "intensity_norm"(14).
        w.write_map_header(2);
        w.write_text("effect_id");
        w.write_text(eff.effect_id());
        w.write_text("intensity_norm");
        w.write_f64(eff.intensity_norm())?;
    }
    Ok(())
}

fn write_keyframes<S: CborSink>(
    w: &mut CborWriter<S>,
    keyframes: &[ClipKeyframe],
) -> Result<(), HashError> {
    w.write_array_header(keyframes.len());
    for kf in keyframes {
        // Keys sorted: "value"(5) < "easing"(6) < "property"(8) < "offset_flicks"(13).
        w.write_map_header(4);
        w.write_text("value");
        w.write_f64(kf.value())?;
        w.write_text("easing");
        w.write_text(kf.easing().as_str());
        w.write_text("property");
        w.write_text(kf.property().as_str());
        w.write_text("offset_flicks");
        w.write_i64(kf.offset_flicks().as_i64());
    }
    Ok(())
}
