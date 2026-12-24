use std::sync::Arc;

use crate::time::{DurationFlicks, NonNegativeFlicks};

use super::creative::ClipCreativeMeta;
use super::error::StoreError;
use super::ids::{ClipId, SpeedMultiplier, TrackId};
use super::media::{MediaKind, TrackKind};
use super::media_payload::MediaPayload;
use super::transform::{ContentAnchor, SpatialTransform};

fn checked_end_flicks(
    start_flicks: NonNegativeFlicks,
    duration_flicks: DurationFlicks,
) -> Result<NonNegativeFlicks, StoreError> {
    let end = start_flicks
        .as_i64()
        .checked_add(duration_flicks.as_i64())
        .ok_or(StoreError::TimeOverflow)?;
    NonNegativeFlicks::try_new(end).map_err(|_| StoreError::TimeOverflow)
}

/// Validated immutable timeline clip with cached overflow-free `end_flicks`.
#[derive(Clone, Debug, PartialEq)]
pub struct Clip {
    clip_id: ClipId,
    start_flicks: NonNegativeFlicks,
    duration_flicks: DurationFlicks,
    end_flicks: NonNegativeFlicks,
    payload: MediaPayload,
    anchor: Option<ContentAnchor>,
    pub(crate) creative: Option<Arc<ClipCreativeMeta>>,
}

impl Clip {
    pub fn try_new(
        clip_id: ClipId,
        start_flicks: NonNegativeFlicks,
        duration_flicks: DurationFlicks,
        payload: MediaPayload,
        anchor: Option<ContentAnchor>,
    ) -> Result<Self, StoreError> {
        let end_flicks = checked_end_flicks(start_flicks, duration_flicks)?;
        Ok(Self {
            clip_id,
            start_flicks,
            duration_flicks,
            end_flicks,
            payload,
            anchor,
            creative: None,
        })
    }

    #[must_use]
    pub fn clip_id(&self) -> &ClipId {
        &self.clip_id
    }

    #[must_use]
    pub const fn start_flicks(&self) -> NonNegativeFlicks {
        self.start_flicks
    }

    #[must_use]
    pub const fn duration_flicks(&self) -> DurationFlicks {
        self.duration_flicks
    }

    #[must_use]
    pub const fn end_flicks(&self) -> NonNegativeFlicks {
        self.end_flicks
    }

    #[must_use]
    pub const fn media_kind(&self) -> MediaKind {
        self.payload.media_kind()
    }

    #[must_use]
    pub const fn payload(&self) -> &MediaPayload {
        &self.payload
    }

    #[must_use]
    pub fn anchor(&self) -> Option<&ContentAnchor> {
        self.anchor.as_ref()
    }

    #[must_use]
    pub const fn source_in_flicks(&self) -> Option<NonNegativeFlicks> {
        self.payload.source_in_flicks()
    }

    #[must_use]
    pub const fn speed(&self) -> Option<SpeedMultiplier> {
        self.payload.speed()
    }

    #[must_use]
    pub const fn transform(&self) -> Option<&SpatialTransform> {
        self.payload.transform()
    }

    pub fn with_timing(
        &self,
        start_flicks: NonNegativeFlicks,
        duration_flicks: DurationFlicks,
    ) -> Result<Self, StoreError> {
        let end_flicks = checked_end_flicks(start_flicks, duration_flicks)?;
        Ok(Self {
            clip_id: self.clip_id.clone(),
            start_flicks,
            duration_flicks,
            end_flicks,
            payload: self.payload.clone(),
            anchor: self.anchor.clone(),
            creative: self.creative.clone(),
        })
    }

    pub fn with_payload_and_timing(
        &self,
        payload: MediaPayload,
        start_flicks: NonNegativeFlicks,
        duration_flicks: DurationFlicks,
    ) -> Result<Self, StoreError> {
        let end_flicks = checked_end_flicks(start_flicks, duration_flicks)?;
        Ok(Self {
            clip_id: self.clip_id.clone(),
            start_flicks,
            duration_flicks,
            end_flicks,
            payload,
            anchor: self.anchor.clone(),
            creative: self.creative.clone(),
        })
    }

    #[must_use]
    pub fn with_anchor(&self, anchor: Option<ContentAnchor>) -> Self {
        Self {
            clip_id: self.clip_id.clone(),
            start_flicks: self.start_flicks,
            duration_flicks: self.duration_flicks,
            end_flicks: self.end_flicks,
            payload: self.payload.clone(),
            anchor,
            creative: self.creative.clone(),
        }
    }
}

/// Explicit silence/blank gap item allowed strictly on magnetic `Main` tracks (`SRS §3.2`).
#[derive(Clone, Debug, Eq, PartialEq, Hash)]
pub struct Gap {
    gap_id: ClipId,
    start_flicks: NonNegativeFlicks,
    duration_flicks: DurationFlicks,
    end_flicks: NonNegativeFlicks,
}

impl Gap {
    pub fn try_new(
        gap_id: ClipId,
        start_flicks: NonNegativeFlicks,
        duration_flicks: DurationFlicks,
    ) -> Result<Self, StoreError> {
        let end_flicks = checked_end_flicks(start_flicks, duration_flicks)?;
        Ok(Self {
            gap_id,
            start_flicks,
            duration_flicks,
            end_flicks,
        })
    }

    #[must_use]
    pub fn gap_id(&self) -> &ClipId {
        &self.gap_id
    }

    #[must_use]
    pub const fn start_flicks(&self) -> NonNegativeFlicks {
        self.start_flicks
    }

    #[must_use]
    pub const fn duration_flicks(&self) -> DurationFlicks {
        self.duration_flicks
    }

    #[must_use]
    pub const fn end_flicks(&self) -> NonNegativeFlicks {
        self.end_flicks
    }

    pub fn with_timing(
        &self,
        start_flicks: NonNegativeFlicks,
        duration_flicks: DurationFlicks,
    ) -> Result<Self, StoreError> {
        let end_flicks = checked_end_flicks(start_flicks, duration_flicks)?;
        Ok(Self {
            gap_id: self.gap_id.clone(),
            start_flicks,
            duration_flicks,
            end_flicks,
        })
    }
}

/// Discriminated track item stored contiguously inside `Track::items`.
#[derive(Clone, Debug, PartialEq)]
pub enum TrackItem {
    Clip(Clip),
    Gap(Gap),
}

impl TrackItem {
    #[must_use]
    pub fn item_id(&self) -> &ClipId {
        match self {
            Self::Clip(c) => c.clip_id(),
            Self::Gap(g) => g.gap_id(),
        }
    }

    #[must_use]
    pub const fn start_flicks(&self) -> NonNegativeFlicks {
        match self {
            Self::Clip(c) => c.start_flicks(),
            Self::Gap(g) => g.start_flicks(),
        }
    }

    #[must_use]
    pub const fn duration_flicks(&self) -> DurationFlicks {
        match self {
            Self::Clip(c) => c.duration_flicks(),
            Self::Gap(g) => g.duration_flicks(),
        }
    }

    #[must_use]
    pub const fn end_flicks(&self) -> NonNegativeFlicks {
        match self {
            Self::Clip(c) => c.end_flicks(),
            Self::Gap(g) => g.end_flicks(),
        }
    }

    #[must_use]
    pub const fn is_gap(&self) -> bool {
        matches!(self, Self::Gap(_))
    }

    #[must_use]
    pub const fn as_clip(&self) -> Option<&Clip> {
        match self {
            Self::Clip(c) => Some(c),
            Self::Gap(_) => None,
        }
    }

    #[must_use]
    pub const fn as_gap(&self) -> Option<&Gap> {
        match self {
            Self::Gap(g) => Some(g),
            Self::Clip(_) => None,
        }
    }

    /// Returns a cloned item stamped at `start_flicks` with its exact `duration_flicks` preserved.
    pub fn with_start_flicks(&self, start_flicks: NonNegativeFlicks) -> Result<Self, StoreError> {
        match self {
            Self::Clip(c) => Ok(Self::Clip(
                c.with_timing(start_flicks, c.duration_flicks())?,
            )),
            Self::Gap(g) => Ok(Self::Gap(g.with_timing(start_flicks, g.duration_flicks())?)),
        }
    }
}

/// Immutable structurally-shared timeline track with cached `end_flicks` and dirty-track `track_rev`.
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    track_id: TrackId,
    kind: TrackKind,
    name: Arc<str>,
    muted: bool,
    locked: bool,
    hidden: bool,
    track_rev: u64,
    items: Arc<[TrackItem]>,
    end_flicks: NonNegativeFlicks,
}

impl Track {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn from_validated(
        track_id: TrackId,
        kind: TrackKind,
        name: Arc<str>,
        muted: bool,
        locked: bool,
        hidden: bool,
        track_rev: u64,
        items: Arc<[TrackItem]>,
    ) -> Self {
        let end_flicks = items
            .iter()
            .map(TrackItem::end_flicks)
            .max()
            .unwrap_or(NonNegativeFlicks::ZERO);
        Self {
            track_id,
            kind,
            name,
            muted,
            locked,
            hidden,
            track_rev,
            items,
            end_flicks,
        }
    }

    #[must_use]
    pub fn track_id(&self) -> &TrackId {
        &self.track_id
    }

    #[must_use]
    pub const fn kind(&self) -> TrackKind {
        self.kind
    }

    #[must_use]
    pub fn name(&self) -> &str {
        &self.name
    }

    pub(crate) fn name_arc(&self) -> Arc<str> {
        Arc::clone(&self.name)
    }

    pub(crate) fn items_arc(&self) -> Arc<[TrackItem]> {
        Arc::clone(&self.items)
    }

    pub(crate) fn items_arc_ref(&self) -> &Arc<[TrackItem]> {
        &self.items
    }

    #[must_use]
    pub const fn muted(&self) -> bool {
        self.muted
    }

    #[must_use]
    pub const fn locked(&self) -> bool {
        self.locked
    }

    #[must_use]
    pub const fn hidden(&self) -> bool {
        self.hidden
    }

    #[must_use]
    pub const fn track_rev(&self) -> u64 {
        self.track_rev
    }

    #[must_use]
    pub fn items(&self) -> &[TrackItem] {
        &self.items
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.items.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    #[must_use]
    pub const fn end_flicks(&self) -> NonNegativeFlicks {
        self.end_flicks
    }
}
