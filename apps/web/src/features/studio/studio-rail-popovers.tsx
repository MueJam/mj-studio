import type { StudioTheme } from "../viewport/types";
import { CircleAlert, Keyboard, Moon, Sun } from "./studio-icons";

const SHORTCUT_ROWS: readonly (readonly [string, string])[] = [
  ["Space", "Play or pause"],
  ["J / L", "Step back or forward"],
  ["K", "Pause playback"],
  ["S", "Split at playhead"],
  ["⌫", "Delete selected clip"],
];

export function RailSettingsPopover(p: {
  readonly theme: StudioTheme;
  readonly shortcutsOn: boolean;
  readonly onToggleTheme: () => void;
  readonly onToggleShortcuts: () => void;
}) {
  return (
    <div className="studio-rail-popover" role="dialog" aria-label="Studio settings">
      <p className="studio-rail-popover__title">Workspace</p>
      <button
        type="button"
        className="studio-rail-popover__row"
        data-testid="rail-theme-toggle"
        onClick={p.onToggleTheme}
      >
        <span className="studio-rail-popover__icon">{p.theme === "dark" ? <Sun /> : <Moon />}</span>
        <span>
          <strong>{p.theme === "dark" ? "Light workspace" : "Dark workspace"}</strong>
          <small>{p.theme === "dark" ? "Paper and iris" : "Graphite and ice"}</small>
        </span>
      </button>
      <button
        type="button"
        className="studio-rail-popover__row"
        aria-pressed={p.shortcutsOn}
        data-testid="rail-shortcuts-toggle"
        onClick={p.onToggleShortcuts}
      >
        <span className="studio-rail-popover__icon">
          <Keyboard />
        </span>
        <span>
          <strong>Keyboard shortcuts</strong>
          <small>{p.shortcutsOn ? "Single keys are active" : "Typing normally"}</small>
        </span>
        <span className="studio-rail-popover__state">{p.shortcutsOn ? "On" : "Off"}</span>
      </button>
    </div>
  );
}

export function RailHelpPopover() {
  return (
    <div className="studio-rail-popover" role="dialog" aria-label="Keyboard shortcuts">
      <p className="studio-rail-popover__title">Keyboard</p>
      <ul className="studio-rail-popover__shortcuts">
        {SHORTCUT_ROWS.map(([key, label]) => (
          <li key={key}>
            <kbd>{key}</kbd>
            <span>{label}</span>
          </li>
        ))}
      </ul>
      <p className="studio-rail-popover__hint">
        <CircleAlert /> Shortcuts pause while you type in a field.
      </p>
    </div>
  );
}
