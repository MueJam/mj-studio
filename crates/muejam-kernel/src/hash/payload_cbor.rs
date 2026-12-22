use crate::model::{
    AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload, CaptionPayload,
    ColorSpaceId, GeneratorPayload, ImagePayload, MediaPayload, VectorPayload, VideoPayload,
    VisualGeneratorPayload,
};

use super::cbor::{CborSink, CborWriter};
use super::error::HashError;
use super::snapshot_cbor::write_transform;

pub(crate) const fn color_space_str(cs: ColorSpaceId) -> &'static str {
    match cs {
        ColorSpaceId::Rec709 => "rec709",
        ColorSpaceId::Bt2020Pq => "bt2020_pq",
        ColorSpaceId::Bt2020Hlg => "bt2020_hlg",
    }
}

const fn stem_role_str(role: AudioStemRole) -> &'static str {
    match role {
        AudioStemRole::Voice => "voice",
        AudioStemRole::Music => "music",
        AudioStemRole::Other => "other",
    }
}

pub(crate) fn write_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    p: &MediaPayload,
) -> Result<(), HashError> {
    match p {
        MediaPayload::Video(v) => write_video_payload(w, v),
        MediaPayload::Image(i) => write_image_payload(w, i),
        MediaPayload::Audio(a) => write_audio_payload(w, a),
        MediaPayload::Vector(v) => write_vector_payload(w, v),
        MediaPayload::Caption(c) => write_caption_payload(w, c),
        MediaPayload::Generator(g) => write_generator_payload(w, g),
    }
}

fn write_video_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    v: &VideoPayload,
) -> Result<(), HashError> {
    w.write_map_header(11);
    w.write_text("type");
    w.write_text("video");
    w.write_text("speed");
    w.write_f64(v.speed().as_f64())?;
    w.write_text("transform");
    write_transform(w, v.transform())?;
    w.write_text("audio_muted");
    w.write_bool(v.audio_muted());
    w.write_text("color_space");
    w.write_text(color_space_str(v.color_space()));
    w.write_text("gain_linear");
    w.write_f64(v.gain_linear().as_f64())?;
    w.write_text("asset_sha256");
    w.write_text(v.asset_sha256().as_str());
    w.write_text("master_width_px");
    w.write_u64(u64::from(v.master_width_px().get()));
    w.write_text("master_height_px");
    w.write_u64(u64::from(v.master_height_px().get()));
    w.write_text("source_in_flicks");
    w.write_i64(v.source_in_flicks().as_i64());
    w.write_text("has_embedded_audio");
    w.write_bool(v.has_embedded_audio());
    Ok(())
}

fn write_image_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    i: &ImagePayload,
) -> Result<(), HashError> {
    w.write_map_header(6);
    w.write_text("type");
    w.write_text("image");
    w.write_text("transform");
    write_transform(w, i.transform())?;
    w.write_text("color_space");
    w.write_text(color_space_str(i.color_space()));
    w.write_text("asset_sha256");
    w.write_text(i.asset_sha256().as_str());
    w.write_text("master_width_px");
    w.write_u64(u64::from(i.master_width_px().get()));
    w.write_text("master_height_px");
    w.write_u64(u64::from(i.master_height_px().get()));
    Ok(())
}

fn write_audio_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    a: &AudioPayload,
) -> Result<(), HashError> {
    w.write_map_header(7);
    w.write_text("role");
    w.write_text(stem_role_str(a.role()));
    w.write_text("type");
    w.write_text("audio");
    w.write_text("speed");
    w.write_f64(a.speed().as_f64())?;
    w.write_text("gain_linear");
    w.write_f64(a.gain_linear().as_f64())?;
    w.write_text("asset_sha256");
    w.write_text(a.asset_sha256().as_str());
    w.write_text("sample_rate_hz");
    w.write_u64(u64::from(a.sample_rate_hz().get()));
    w.write_text("source_in_flicks");
    w.write_i64(a.source_in_flicks().as_i64());
    Ok(())
}

fn write_vector_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    v: &VectorPayload,
) -> Result<(), HashError> {
    w.write_map_header(5);
    w.write_text("type");
    w.write_text("vector");
    w.write_text("transform");
    write_transform(w, v.transform())?;
    w.write_text("asset_sha256");
    w.write_text(v.asset_sha256().as_str());
    w.write_text("master_width_px");
    w.write_u64(u64::from(v.master_width_px().get()));
    w.write_text("master_height_px");
    w.write_u64(u64::from(v.master_height_px().get()));
    Ok(())
}

fn write_caption_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    c: &CaptionPayload,
) -> Result<(), HashError> {
    w.write_map_header(5);
    w.write_text("text");
    w.write_text(c.text());
    w.write_text("type");
    w.write_text("caption");
    w.write_text("transform");
    write_transform(w, c.transform())?;
    w.write_text("font_family");
    w.write_text(c.font_family());
    w.write_text("font_size_px");
    w.write_f32(c.font_size_px())?;
    Ok(())
}

fn write_generator_payload<S: CborSink>(
    w: &mut CborWriter<S>,
    g: &GeneratorPayload,
) -> Result<(), HashError> {
    match g {
        GeneratorPayload::Visual(v) => write_visual_gen(w, v),
        GeneratorPayload::Audio(a) => write_audio_gen(w, a),
        GeneratorPayload::Caption(c) => write_caption_gen(w, c),
    }
}

fn write_opt_text<S: CborSink>(w: &mut CborWriter<S>, opt: Option<&str>) {
    match opt {
        Some(s) => w.write_text(s),
        None => w.write_null(),
    }
}

fn write_visual_gen<S: CborSink>(
    w: &mut CborWriter<S>,
    v: &VisualGeneratorPayload,
) -> Result<(), HashError> {
    w.write_map_header(7);
    w.write_text("type");
    w.write_text("generator");
    w.write_text("label");
    w.write_text(v.label());
    w.write_text("channel");
    w.write_text("visual");
    w.write_text("intent_id");
    write_opt_text(w, v.intent_id());
    w.write_text("transform");
    write_transform(w, v.transform())?;
    w.write_text("master_width_px");
    w.write_u64(u64::from(v.master_width_px().get()));
    w.write_text("master_height_px");
    w.write_u64(u64::from(v.master_height_px().get()));
    Ok(())
}

fn write_audio_gen<S: CborSink>(
    w: &mut CborWriter<S>,
    a: &AudioGeneratorPayload,
) -> Result<(), HashError> {
    w.write_map_header(6);
    w.write_text("role");
    w.write_text(stem_role_str(a.role()));
    w.write_text("type");
    w.write_text("generator");
    w.write_text("label");
    w.write_text(a.label());
    w.write_text("channel");
    w.write_text("audio");
    w.write_text("intent_id");
    write_opt_text(w, a.intent_id());
    w.write_text("gain_linear");
    w.write_f64(a.gain_linear().as_f64())?;
    Ok(())
}

fn write_caption_gen<S: CborSink>(
    w: &mut CborWriter<S>,
    c: &CaptionGeneratorPayload,
) -> Result<(), HashError> {
    w.write_map_header(6);
    w.write_text("text");
    w.write_text(c.text());
    w.write_text("type");
    w.write_text("generator");
    w.write_text("label");
    w.write_text(c.label());
    w.write_text("channel");
    w.write_text("caption");
    w.write_text("intent_id");
    write_opt_text(w, c.intent_id());
    w.write_text("transform");
    write_transform(w, c.transform())?;
    Ok(())
}
