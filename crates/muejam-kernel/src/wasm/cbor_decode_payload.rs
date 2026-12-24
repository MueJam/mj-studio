mod creative;

use std::num::NonZeroU32;

use crate::hash::HashError;
use crate::hash::cbor::CborReader;
use crate::model::{
    AssetSha256, AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload,
    CaptionPayload, Clip, ClipId, ColorSpaceId, ContentAnchor, FitMode, GainLinear, Gap,
    GeneratorPayload, ImagePayload, MediaPayload, SpatialTransform, SpatialTransformSpec,
    SpeedMultiplier, TrackItem, VectorPayload, VideoPayload, VideoPayloadSpec,
    VisualGeneratorPayload,
};
use crate::time::{DurationFlicks, NonNegativeFlicks};

use super::codec::KernelAbiError;

pub(crate) fn parse_color_space(raw: &str) -> Result<ColorSpaceId, HashError> {
    match raw {
        "rec709" => Ok(ColorSpaceId::Rec709),
        "bt2020_pq" => Ok(ColorSpaceId::Bt2020Pq),
        "bt2020_hlg" => Ok(ColorSpaceId::Bt2020Hlg),
        _ => Err(HashError::InvalidFieldValue {
            field: "color_space",
        }),
    }
}

fn parse_stem_role(raw: &str) -> Result<AudioStemRole, HashError> {
    match raw {
        "voice" => Ok(AudioStemRole::Voice),
        "music" => Ok(AudioStemRole::Music),
        "other" => Ok(AudioStemRole::Other),
        _ => Err(HashError::InvalidFieldValue { field: "role" }),
    }
}

fn parse_fit_mode(raw: &str) -> Result<FitMode, HashError> {
    match raw {
        "contain" => Ok(FitMode::Contain),
        "cover" => Ok(FitMode::Cover),
        "native" => Ok(FitMode::Native),
        _ => Err(HashError::InvalidFieldValue { field: "fit_mode" }),
    }
}

pub(crate) fn read_nz_u32(
    r: &mut CborReader<'_>,
    field: &'static str,
) -> Result<NonZeroU32, HashError> {
    let raw = r.read_u64(field)?;
    let v = u32::try_from(raw).map_err(|_| HashError::InvalidFieldValue { field })?;
    NonZeroU32::new(v).ok_or(HashError::InvalidFieldValue { field })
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

fn read_clip_id(r: &mut CborReader<'_>, field: &'static str) -> Result<ClipId, HashError> {
    ClipId::try_new(r.read_text(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

fn read_sha(r: &mut CborReader<'_>, field: &'static str) -> Result<AssetSha256, HashError> {
    AssetSha256::try_new(r.read_text(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

fn read_speed(r: &mut CborReader<'_>) -> Result<SpeedMultiplier, HashError> {
    SpeedMultiplier::try_new(r.read_f64("speed")?)
        .map_err(|_| HashError::InvalidFieldValue { field: "speed" })
}

fn read_gain(r: &mut CborReader<'_>) -> Result<GainLinear, HashError> {
    GainLinear::try_new(r.read_f64("gain_linear")?).map_err(|_| HashError::InvalidFieldValue {
        field: "gain_linear",
    })
}

fn req<T>(opt: Option<T>, field: &'static str) -> Result<T, HashError> {
    opt.ok_or(HashError::MissingRequiredField { field })
}

pub(crate) fn decode_transform(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<SpatialTransform, KernelAbiError> {
    let len = r.read_map_len("transform")?;
    let mut prev: Option<&[u8]> = None;
    let (mut sx, mut sy, mut fm, mut op, mut rot) = (None, None, None, None, None);
    let (mut ax, mut ay, mut px, mut py) = (None, None, None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("transform_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "scale_x" => sx = Some(r.read_f64("scale_x")?),
            "scale_y" => sy = Some(r.read_f64("scale_y")?),
            "fit_mode" => fm = Some(parse_fit_mode(r.read_text("fit_mode")?)?),
            "opacity_norm" => op = Some(r.read_f64("opacity_norm")?),
            "rotation_rad" => rot = Some(r.read_f64("rotation_rad")?),
            "anchor_x_norm" => ax = Some(r.read_f64("anchor_x_norm")?),
            "anchor_y_norm" => ay = Some(r.read_f64("anchor_y_norm")?),
            "position_x_norm" => px = Some(r.read_f64("position_x_norm")?),
            "position_y_norm" => py = Some(r.read_f64("position_y_norm")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    Ok(SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: req(px, "position_x_norm")?,
        position_y_norm: req(py, "position_y_norm")?,
        anchor_x_norm: req(ax, "anchor_x_norm")?,
        anchor_y_norm: req(ay, "anchor_y_norm")?,
        scale_x: req(sx, "scale_x")?,
        scale_y: req(sy, "scale_y")?,
        rotation_rad: req(rot, "rotation_rad")?,
        opacity_norm: req(op, "opacity_norm")?,
        fit_mode: req(fm, "fit_mode")?,
    })?)
}

fn decode_anchor(r: &mut CborReader<'_>, depth: usize) -> Result<ContentAnchor, KernelAbiError> {
    let len = r.read_map_len("anchor")?;
    let mut prev: Option<&[u8]> = None;
    let (mut parent_id, mut s_pts) = (None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("anchor_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "parent_clip_id" => parent_id = Some(read_clip_id(r, "parent_clip_id")?),
            "source_pts_flicks" => s_pts = Some(read_non_neg(r, "source_pts_flicks")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    Ok(ContentAnchor::new(
        req(parent_id, "parent_clip_id")?,
        req(s_pts, "source_pts_flicks")?,
    ))
}

#[derive(Default)]
struct PayloadAcc {
    kind: Option<String>,
    channel: Option<String>,
    role: Option<AudioStemRole>,
    speed: Option<SpeedMultiplier>,
    transform: Option<SpatialTransform>,
    audio_muted: Option<bool>,
    color_space: Option<ColorSpaceId>,
    gain_linear: Option<GainLinear>,
    asset_sha256: Option<AssetSha256>,
    master_width_px: Option<NonZeroU32>,
    master_height_px: Option<NonZeroU32>,
    source_in_flicks: Option<NonNegativeFlicks>,
    has_embedded_audio: Option<bool>,
    sample_rate_hz: Option<NonZeroU32>,
    text: Option<String>,
    font_family: Option<String>,
    font_size_px: Option<f32>,
    label: Option<String>,
    intent_id: Option<Option<String>>,
}

impl PayloadAcc {
    fn read_field(
        &mut self,
        k: &str,
        r: &mut CborReader<'_>,
        depth: usize,
    ) -> Result<(), KernelAbiError> {
        match k {
            "type" => self.kind = Some(r.read_text("type")?.to_owned()),
            "channel" => self.channel = Some(r.read_text("channel")?.to_owned()),
            "role" => self.role = Some(parse_stem_role(r.read_text("role")?)?),
            "speed" => self.speed = Some(read_speed(r)?),
            "transform" => self.transform = Some(decode_transform(r, depth + 1)?),
            "audio_muted" => self.audio_muted = Some(r.read_bool("audio_muted")?),
            "color_space" => {
                self.color_space = Some(parse_color_space(r.read_text("color_space")?)?)
            }
            "gain_linear" => self.gain_linear = Some(read_gain(r)?),
            "asset_sha256" => self.asset_sha256 = Some(read_sha(r, "asset_sha256")?),
            "master_width_px" => self.master_width_px = Some(read_nz_u32(r, "master_width_px")?),
            "master_height_px" => self.master_height_px = Some(read_nz_u32(r, "master_height_px")?),
            "source_in_flicks" => {
                self.source_in_flicks = Some(read_non_neg(r, "source_in_flicks")?)
            }
            "has_embedded_audio" => {
                self.has_embedded_audio = Some(r.read_bool("has_embedded_audio")?)
            }
            "sample_rate_hz" => self.sample_rate_hz = Some(read_nz_u32(r, "sample_rate_hz")?),
            "text" => self.text = Some(r.read_text("text")?.to_owned()),
            "font_family" => self.font_family = Some(r.read_text("font_family")?.to_owned()),
            "font_size_px" => self.font_size_px = Some(r.read_f32("font_size_px")?),
            "label" => self.label = Some(r.read_text("label")?.to_owned()),
            "intent_id" => {
                self.intent_id = Some(if r.peek_is_null()? {
                    r.consume_null("intent_id")?;
                    None
                } else {
                    Some(r.read_text("intent_id")?.to_owned())
                });
            }
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
        Ok(())
    }

    fn finish_generator(self) -> Result<MediaPayload, KernelAbiError> {
        let ch = req(self.channel, "channel")?;
        let intent = req(self.intent_id, "intent_id")?;
        let label = req(self.label, "label")?;
        match ch.as_str() {
            "visual" => Ok(MediaPayload::Generator(GeneratorPayload::Visual(
                VisualGeneratorPayload::try_new(
                    intent.as_deref(),
                    &label,
                    req(self.master_width_px, "master_width_px")?,
                    req(self.master_height_px, "master_height_px")?,
                    req(self.transform, "transform")?,
                )?,
            ))),
            "audio" => Ok(MediaPayload::Generator(GeneratorPayload::Audio(
                AudioGeneratorPayload::try_new(
                    intent.as_deref(),
                    &label,
                    req(self.gain_linear, "gain_linear")?,
                    req(self.role, "role")?,
                )?,
            ))),
            "caption" => Ok(MediaPayload::Generator(GeneratorPayload::Caption(
                CaptionGeneratorPayload::try_new(
                    intent.as_deref(),
                    &label,
                    &req(self.text, "text")?,
                    req(self.transform, "transform")?,
                )?,
            ))),
            _ => Err(HashError::InvalidFieldValue { field: "channel" }.into()),
        }
    }

    fn finish(self) -> Result<MediaPayload, KernelAbiError> {
        let kind = req(self.kind.clone(), "type")?;
        match kind.as_str() {
            "video" => Ok(MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
                asset_sha256: req(self.asset_sha256, "asset_sha256")?,
                master_width_px: req(self.master_width_px, "master_width_px")?,
                master_height_px: req(self.master_height_px, "master_height_px")?,
                color_space: req(self.color_space, "color_space")?,
                source_in_flicks: req(self.source_in_flicks, "source_in_flicks")?,
                speed: req(self.speed, "speed")?,
                transform: req(self.transform, "transform")?,
                has_embedded_audio: req(self.has_embedded_audio, "has_embedded_audio")?,
                gain_linear: req(self.gain_linear, "gain_linear")?,
                audio_muted: req(self.audio_muted, "audio_muted")?,
            }))),
            "image" => Ok(MediaPayload::Image(ImagePayload::new(
                req(self.asset_sha256, "asset_sha256")?,
                req(self.master_width_px, "master_width_px")?,
                req(self.master_height_px, "master_height_px")?,
                req(self.color_space, "color_space")?,
                req(self.transform, "transform")?,
            ))),
            "audio" => Ok(MediaPayload::Audio(AudioPayload::new(
                req(self.asset_sha256, "asset_sha256")?,
                req(self.sample_rate_hz, "sample_rate_hz")?,
                req(self.source_in_flicks, "source_in_flicks")?,
                req(self.speed, "speed")?,
                req(self.gain_linear, "gain_linear")?,
                req(self.role, "role")?,
            ))),
            "vector" => Ok(MediaPayload::Vector(VectorPayload::new(
                req(self.asset_sha256, "asset_sha256")?,
                req(self.master_width_px, "master_width_px")?,
                req(self.master_height_px, "master_height_px")?,
                req(self.transform, "transform")?,
            ))),
            "caption" => Ok(MediaPayload::Caption(CaptionPayload::try_new(
                &req(self.text, "text")?,
                &req(self.font_family, "font_family")?,
                req(self.font_size_px, "font_size_px")?,
                req(self.transform, "transform")?,
            )?)),
            "generator" => self.finish_generator(),
            _ => Err(HashError::InvalidFieldValue { field: "type" }.into()),
        }
    }
}

fn decode_payload(r: &mut CborReader<'_>, depth: usize) -> Result<MediaPayload, KernelAbiError> {
    let len = r.read_map_len("payload")?;
    let mut prev: Option<&[u8]> = None;
    let mut acc = PayloadAcc::default();
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("payload_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        acc.read_field(k, r, depth)?;
    }
    acc.finish()
}

pub(crate) fn decode_track_item(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<TrackItem, KernelAbiError> {
    let len = r.read_map_len("track_item")?;
    let mut prev: Option<&[u8]> = None;
    let (mut kind, mut clip_id, mut gap_id) = (None, None, None);
    let (mut start, mut dur, mut payload) = (None, None, None);
    let mut anchor: Option<Option<ContentAnchor>> = None;
    let mut creative_meta = None;
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("item_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "kind" => kind = Some(r.read_text("kind")?.to_owned()),
            "clip_id" => clip_id = Some(read_clip_id(r, "clip_id")?),
            "gap_id" => gap_id = Some(read_clip_id(r, "gap_id")?),
            "start_flicks" => start = Some(read_non_neg(r, "start_flicks")?),
            "duration_flicks" => dur = Some(read_dur(r, "duration_flicks")?),
            "payload" => payload = Some(decode_payload(r, depth + 1)?),
            "creative" => creative_meta = Some(creative::decode_creative_meta(r, depth + 1)?),
            "anchor" => {
                if r.peek_is_null()? {
                    r.consume_null("anchor")?;
                    anchor = Some(None);
                } else {
                    anchor = Some(Some(decode_anchor(r, depth + 1)?));
                }
            }
            _ => {
                let _ = r.skip_canonical_item_at_depth(depth + 1)?;
            }
        }
    }
    match req(kind, "kind")?.as_str() {
        "clip" => {
            let clip = Clip::try_new(
                req(clip_id, "clip_id")?,
                req(start, "start_flicks")?,
                req(dur, "duration_flicks")?,
                req(payload, "payload")?,
                anchor.flatten(),
            )?;
            let clip = match creative_meta {
                Some(meta) => clip.with_creative(meta),
                None => clip,
            };
            Ok(TrackItem::Clip(clip))
        }
        "gap" => Ok(TrackItem::Gap(Gap::try_new(
            req(gap_id, "gap_id")?,
            req(start, "start_flicks")?,
            req(dur, "duration_flicks")?,
        )?)),
        _ => Err(HashError::InvalidFieldValue { field: "kind" }.into()),
    }
}

pub(crate) fn decode_clip(r: &mut CborReader<'_>, depth: usize) -> Result<Clip, KernelAbiError> {
    match decode_track_item(r, depth)? {
        TrackItem::Clip(c) => Ok(c),
        TrackItem::Gap(_) => Err(HashError::InvalidFieldType { field: "clip" }.into()),
    }
}

pub(crate) fn decode_gap(r: &mut CborReader<'_>, depth: usize) -> Result<Gap, KernelAbiError> {
    match decode_track_item(r, depth)? {
        TrackItem::Gap(g) => Ok(g),
        TrackItem::Clip(_) => Err(HashError::InvalidFieldType { field: "gap" }.into()),
    }
}
