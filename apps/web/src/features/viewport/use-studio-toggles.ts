import { useCallback, useState } from "react";
import { useStudioPreferences } from "./use-studio-preferences";

/** Theme + shortcut toggles that announce their new state to assistive tech. */
export function useStudioToggles(announce: (message: string) => void) {
  const prefs = useStudioPreferences();
  const [shortcutsOn, setShortcutsOn] = useState(true);
  const toggleShortcuts = useCallback(() => {
    setShortcutsOn((previous) => {
      announce(previous ? "Keyboard shortcuts disabled" : "Keyboard shortcuts enabled");
      return !previous;
    });
  }, [announce]);
  const toggleTheme = useCallback(() => {
    const next = prefs.theme === "dark" ? "light" : "dark";
    prefs.toggleTheme();
    announce(next === "dark" ? "Darkroom theme" : "Paper light theme");
  }, [announce, prefs]);
  return { ...prefs, shortcutsOn, toggleShortcuts, toggleTheme };
}
