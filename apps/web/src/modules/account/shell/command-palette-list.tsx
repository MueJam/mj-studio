"use client";

import { cx } from "../../../lib/cx";
import type { PaletteCommand } from "./command-palette-model";
import type { ShellCopy } from "./shell-copy";

export interface CommandPaletteListProps {
  readonly listboxId: string;
  readonly filtered: readonly PaletteCommand[];
  readonly activeIdx: number;
  readonly shellCopy: ShellCopy;
  readonly onHover: (idx: number) => void;
  readonly onRun: (cmd: PaletteCommand) => void;
}

export function CommandPaletteList(p: CommandPaletteListProps) {
  return (
    <div
      id={p.listboxId}
      role="listbox"
      aria-label={p.shellCopy.commandPaletteResultsLabel}
      className="flex max-h-64 flex-col gap-1 overflow-y-auto"
    >
      {p.filtered.length === 0 ? (
        <div className="px-3 py-4 text-center text-small text-ink-muted">
          {p.shellCopy.commandPaletteEmpty}
        </div>
      ) : (
        p.filtered.map((cmd, idx) => (
          <div
            key={cmd.id}
            id={`${p.listboxId}-${cmd.id}`}
            role="option"
            aria-selected={idx === p.activeIdx}
            tabIndex={-1}
            onMouseEnter={() => p.onHover(idx)}
            onClick={() => p.onRun(cmd)}
            onKeyDown={() => undefined}
            className={cx(
              "flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-small font-semibold",
              idx === p.activeIdx ? "bg-iris-soft text-iris" : "text-ink hover:bg-paper-deep",
            )}
          >
            <span>{cmd.label}</span>
            <span className="text-label font-normal text-ink-muted">{cmd.group}</span>
          </div>
        ))
      )}
    </div>
  );
}
