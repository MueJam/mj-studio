"use client";

import { Check } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cx } from "../../lib/cx";
import { BUTTON_BASE, BUTTON_VARIANTS } from "./styles";

export interface MenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly onSelect?: () => void;
  readonly disabled?: boolean;
  readonly destructive?: boolean;
  readonly selected?: boolean;
}

export interface MenuProps {
  readonly trigger: ReactNode;
  readonly items: readonly MenuItem[];
  readonly label?: string;
  readonly align?: "start" | "end";
  readonly className?: string;
}

type MenuFocusPosition = "first" | "last" | "next" | "previous";

const MENU_KEY_ACTIONS: Readonly<Record<string, MenuFocusPosition>> = {
  ArrowDown: "next",
  ArrowUp: "previous",
  Home: "first",
  End: "last",
};

function resolveMenuTarget(
  position: MenuFocusPosition,
  enabledIndexes: readonly number[],
  activeIndex: number,
): number {
  if (enabledIndexes.length === 0) return -1;
  if (position === "first") return enabledIndexes[0] ?? -1;
  if (position === "last") return enabledIndexes[enabledIndexes.length - 1] ?? -1;
  const current = enabledIndexes.indexOf(activeIndex);
  const offset = position === "next" ? 1 : -1;
  const next =
    current === -1 ? 0 : (current + offset + enabledIndexes.length) % enabledIndexes.length;
  return enabledIndexes[next] ?? -1;
}

export function Menu({ trigger, items, label, align = "start", className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const triggerId = useId();

  const enabledIndexes = items
    .map((item, index) => (item.disabled ? -1 : index))
    .filter((index) => index >= 0);

  function focusItem(position: MenuFocusPosition): void {
    const activeIndex = itemRefs.current.indexOf(
      document.activeElement instanceof HTMLButtonElement ? document.activeElement : null,
    );
    const target = resolveMenuTarget(position, enabledIndexes, activeIndex);
    if (target >= 0) itemRefs.current[target]?.focus();
  }

  function close(restoreFocus = true): void {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    focusItem("first");
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return;
      if (wrapperRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const action = MENU_KEY_ACTIONS[event.key];
    if (action !== undefined) {
      event.preventDefault();
      focusItem(action);
    }
  }

  return (
    <div ref={wrapperRef} className={cx("relative inline-flex", className)}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cx(BUTTON_BASE, BUTTON_VARIANTS.secondary)}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{trigger}</span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          aria-label={label}
          className="mj-popover-panel"
          data-align={align}
          onKeyDown={handleMenuKeyDown}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={cx(
                "mj-focus-ring flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-base text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:text-ink-muted",
                item.destructive && "text-status-error-fg hover:bg-status-error-bg",
              )}
              onClick={() => {
                item.onSelect?.();
                close();
              }}
            >
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="inline-flex size-4 items-center justify-center">
                  {item.selected ? <Check className="size-4" /> : null}
                </span>
                {item.label}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
