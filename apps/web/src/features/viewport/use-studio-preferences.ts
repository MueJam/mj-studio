import { useCallback, useState } from "react";
import {
  readStoredTheme,
  readStoredTimelineSize,
  storeTheme,
  storeTimelineSize,
} from "../studio/studio-prefs";
import type { StudioTheme, StudioTimelineSize } from "./types";

/** Persisted workspace preferences: color theme and timeline height preset. */
export function useStudioPreferences() {
  const [theme, setTheme] = useState<StudioTheme>(() => readStoredTheme());
  const [timelineSize, setTimelineSizeState] = useState<StudioTimelineSize>(() =>
    readStoredTimelineSize(),
  );
  const toggleTheme = useCallback(() => {
    setTheme((previous) => {
      const next: StudioTheme = previous === "dark" ? "light" : "dark";
      storeTheme(next);
      return next;
    });
  }, []);
  const setTimelineSize = useCallback((size: StudioTimelineSize) => {
    setTimelineSizeState(size);
    storeTimelineSize(size);
  }, []);
  return { theme, toggleTheme, timelineSize, setTimelineSize };
}
