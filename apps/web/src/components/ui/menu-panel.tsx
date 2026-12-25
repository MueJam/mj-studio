"use client";

import { Check } from "lucide-react";
import type { KeyboardEvent, MutableRefObject, ReactNode } from "react";
import { cx } from "../../lib/cx";

export interface MenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly onSelect?: () => void;
  readonly disabled?: boolean;
  readonly destructive?: boolean;
  readonly selected?: boolean;
}

export interface MenuPanelProps {
  readonly menuId: string;
  readonly triggerId: string;
  readonly label?: string;
  readonly align: "start" | "end";
  readonly items: readonly MenuItem[];
  readonly itemRefs: MutableRefObject<Array<HTMLButtonElement | null>>;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly onSelect: (item: MenuItem) => void;
}

export function MenuPanel({
  menuId,
  triggerId,
  label,
  align,
  items,
  itemRefs,
  onKeyDown,
  onSelect,
}: MenuPanelProps) {
  return (
    <div
      id={menuId}
      role="menu"
      aria-labelledby={label ? undefined : triggerId}
      aria-label={label}
      className="mj-popover-panel"
      data-align={align}
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => {
        const selectable = item.selected !== undefined;
        return (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: selectable items use role=menuitemcheckbox which supports aria-checked.
          <button
            key={item.id}
            ref={(element) => {
              itemRefs.current[index] = element;
            }}
            type="button"
            role={selectable ? "menuitemcheckbox" : "menuitem"}
            aria-checked={selectable ? Boolean(item.selected) : undefined}
            disabled={item.disabled}
            className={cx(
              "mj-focus-ring flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-base text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:text-ink-muted",
              item.destructive && "text-status-error-fg hover:bg-status-error-bg",
            )}
            onClick={() => onSelect(item)}
          >
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="inline-flex size-4 items-center justify-center">
                {item.selected ? <Check className="size-4" /> : null}
              </span>
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
