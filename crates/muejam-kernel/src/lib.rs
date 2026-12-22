#![forbid(unsafe_code)]
#![cfg_attr(not(test), deny(clippy::panic))]

pub mod time;

pub use time::{
    DurationFlicks, FLICKS_PER_MILLISECOND, FLICKS_PER_SECOND, Flicks, MAX_JS_INT53, MIN_JS_INT53,
    NonNegativeFlicks, RationalRate, TimeError, Timecode,
};
