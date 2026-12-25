"use client";

import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Dialog } from "../../../components/ui/dialog";
import { CONTROL_BASE } from "../../../components/ui/styles";
import type { Locale } from "../../../lib/locale";
import { CommandPaletteList } from "./command-palette-list";
import { buildPaletteCommands } from "./command-palette-model";
import { performWorkspaceLogout } from "./logout-action";
import type { ShellCopy } from "./shell-copy";
import type { ResolvedWorkspaceNavItem } from "./workspace-nav";

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly locale: Locale;
  readonly pathname: string;
  readonly navItems: readonly ResolvedWorkspaceNavItem[];
  readonly shellCopy: ShellCopy;
  readonly onOpenChange: (open: boolean) => void;
}

export function CommandPalette({
  open,
  locale,
  pathname,
  navItems,
  shellCopy,
  onOpenChange,
}: CommandPaletteProps) {
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [busyLogout, setBusyLogout] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogout = useCallback(async () => {
    if (busyLogout) return;
    setBusyLogout(true);
    setError(null);
    const res = await performWorkspaceLogout(locale);
    if (!res.ok) {
      setBusyLogout(false);
      setError(shellCopy.signOutError);
    }
  }, [busyLogout, locale, shellCopy.signOutError]);

  const commands = useMemo(
    () =>
      buildPaletteCommands({
        locale,
        pathname,
        navItems,
        shellCopy,
        busyLogout,
        onLogout: handleLogout,
      }),
    [busyLogout, handleLogout, locale, navItems, pathname, shellCopy],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q.length === 0 ? commands : commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    setError(null);
    queueMicrotask(() => inputRef.current?.focus());
  }, [open]);

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing || filtered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIdx((i) => (i + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter" && filtered[activeIdx] !== undefined) {
      event.preventDefault();
      void filtered[activeIdx].run();
    }
  }

  const activeId = filtered[activeIdx] ? `${listboxId}-${filtered[activeIdx].id}` : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={shellCopy.commandPaletteTitle}
      closeLabel={shellCopy.closeLabel}
    >
      <div className="flex flex-col gap-3">
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          data-testid="command-palette-input"
          placeholder={shellCopy.commandPalettePlaceholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIdx(0);
          }}
          onKeyDown={onInputKeyDown}
          className={CONTROL_BASE}
        />
        {error !== null ? (
          <p role="status" aria-live="polite" className="text-small text-status-error-fg">
            {error}
          </p>
        ) : null}
        <CommandPaletteList
          listboxId={listboxId}
          filtered={filtered}
          activeIdx={activeIdx}
          shellCopy={shellCopy}
          onHover={setActiveIdx}
          onRun={(cmd) => void cmd.run()}
        />
      </div>
    </Dialog>
  );
}
