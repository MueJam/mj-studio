use std::fmt;

use super::media::{MediaKind, TrackKind};

/// Typed errors returned by `muejam-kernel` model constructors and immutable store operations.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum StoreError {
    InvalidId {
        field: &'static str,
    },
    InvalidName,
    InvalidAssetSha256,
    InvalidCaptionText,
    InvalidFloat {
        field: &'static str,
    },
    OutOfRange {
        field: &'static str,
    },
    TimeOverflow,
    RevisionOverflow,
    MaxTracksExceeded {
        max: usize,
    },
    MaxClipsPerTrackExceeded {
        max: usize,
    },
    MaxTotalClipsExceeded {
        max: usize,
    },
    DuplicateMainTrack,
    DuplicateTrackId,
    DuplicateItemId,
    DuplicateBatchTrackId,
    TrackNotFound,
    ItemNotFound,
    TrackLocked,
    InvalidMediaTrackBinding {
        track_kind: TrackKind,
        media_kind: MediaKind,
    },
    GapNotAllowedOnTrack {
        track_kind: TrackKind,
    },
    ExpectedClipFoundGap,
    MagneticTrackNotContiguous,
    AnchorNotAllowedOnMainTrack,
    SelfAnchor,
    DanglingAnchorTarget,
    AnchorCycleOrDepthExceeded {
        max_depth: usize,
    },
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::InvalidId { field } => write!(f, "invalid bounded identifier for {field}"),
            Self::InvalidName => write!(f, "name must be non-empty and within byte limit"),
            Self::InvalidAssetSha256 => write!(f, "asset sha256 must be 64 lowercase hex chars"),
            Self::InvalidCaptionText => write!(f, "caption text must be non-empty and bounded"),
            Self::InvalidFloat { field } => write!(f, "non-finite float in {field}"),
            Self::OutOfRange { field } => write!(f, "value out of allowed range for {field}"),
            Self::TimeOverflow => write!(f, "flicks arithmetic overflowed i64 bounds"),
            Self::RevisionOverflow => write!(f, "snapshot revision counter overflowed u64"),
            Self::MaxTracksExceeded { max } => write!(f, "track count exceeds MAX_TRACKS ({max})"),
            Self::MaxClipsPerTrackExceeded { max } => {
                write!(f, "track item count exceeds MAX_CLIPS_PER_TRACK ({max})")
            }
            Self::MaxTotalClipsExceeded { max } => {
                write!(f, "total item count exceeds MAX_TOTAL_CLIPS ({max})")
            }
            Self::DuplicateMainTrack => write!(f, "timeline allows at most one main track"),
            Self::DuplicateTrackId => write!(f, "duplicate track id in timeline"),
            Self::DuplicateItemId => write!(f, "duplicate clip or gap id across timeline"),
            Self::DuplicateBatchTrackId => write!(f, "duplicate track id in batch update"),
            Self::TrackNotFound => write!(f, "track id not found in timeline"),
            Self::ItemNotFound => write!(f, "clip or gap id not found on track"),
            Self::TrackLocked => write!(f, "cannot mutate a locked track"),
            Self::InvalidMediaTrackBinding {
                track_kind,
                media_kind,
            } => write!(
                f,
                "media {media_kind:?} is not allowed on track {track_kind:?}"
            ),
            Self::GapNotAllowedOnTrack { track_kind } => {
                write!(
                    f,
                    "explicit gap items are not allowed on {track_kind:?} track"
                )
            }
            Self::ExpectedClipFoundGap => write!(f, "expected clip item, found explicit gap"),
            Self::MagneticTrackNotContiguous => {
                write!(
                    f,
                    "main track items must be contiguous from 0 without implicit gaps"
                )
            }
            Self::AnchorNotAllowedOnMainTrack => {
                write!(f, "main track clips cannot carry a content anchor")
            }
            Self::SelfAnchor => write!(f, "clip cannot anchor to itself"),
            Self::DanglingAnchorTarget => {
                write!(f, "anchor target clip does not exist or is a gap")
            }
            Self::AnchorCycleOrDepthExceeded { max_depth } => {
                write!(f, "anchor chain forms a cycle or exceeds depth {max_depth}")
            }
        }
    }
}

impl std::error::Error for StoreError {}
