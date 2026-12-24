/** Project persistence limits shared by the editor store before the validator chunk loads. */
export const PROJECT_SCHEMA_VERSION = 3 as const;
export const PROJECT_SCHEMA_VERSION_V2 = 2 as const;
export const PROJECT_SCHEMA_VERSION_V1 = 1 as const;
export const MAX_PROJECT_IMPORT_BYTES = 262_144;
export const MAX_PROJECT_BIN_ITEMS = 500;
export const MAX_PROJECT_TRACKS = 32;
export const MAX_TRACK_ITEMS = 1_000;
export const MAX_WAVEFORM_POINTS = 256;
export const MAX_BOOKMARKS = 500;
