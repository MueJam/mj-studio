import {
  STUDIO_TIMELINE_SIZES,
  type StudioTheme,
  type StudioTimelineSize,
} from "../viewport/types";

const THEME_KEY = "muejam:studio-theme";
const TIMELINE_SIZE_KEY = "muejam:studio-timeline-size";

function storage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readStoredTheme(): StudioTheme {
  try {
    return storage()?.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function storeTheme(theme: StudioTheme): void {
  try {
    storage()?.setItem(THEME_KEY, theme);
  } catch {
    // Private browsing or blocked storage keeps the choice in memory only.
  }
}

export function readStoredTimelineSize(): StudioTimelineSize {
  try {
    const value = storage()?.getItem(TIMELINE_SIZE_KEY);
    return STUDIO_TIMELINE_SIZES.find((candidate) => candidate === value) ?? "comfort";
  } catch {
    return "comfort";
  }
}

export function storeTimelineSize(size: StudioTimelineSize): void {
  try {
    storage()?.setItem(TIMELINE_SIZE_KEY, size);
  } catch {
    // Keep the in-memory choice when storage is blocked.
  }
}
