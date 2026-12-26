"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cx } from "../../lib/cx";
import { MENU_KEY_ACTIONS, type MenuFocusPosition, resolveMenuTarget } from "./menu-focus";
import { type MenuItem, MenuPanel } from "./menu-panel";
import { BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS } from "./styles";

export type { MenuItem } from "./menu-panel";

export interface MenuProps {
  readonly trigger: ReactNode;
  readonly items: readonly MenuItem[];
  readonly label?: string;
  readonly align?: "start" | "end";
  readonly className?: string;
  readonly triggerClassName?: string;
}

export function Menu({
  trigger,
  items,
  label,
  align = "start",
  className,
  triggerClassName,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openFocusRef = useRef<MenuFocusPosition>("first");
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

  function openWithFocus(position: MenuFocusPosition): void {
    openFocusRef.current = position;
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    focusItem(openFocusRef.current);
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
      openWithFocus(event.key === "ArrowUp" ? "last" : "first");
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

  function selectItem(item: MenuItem): void {
    item.onSelect?.();
    close();
  }

  return (
    <div ref={wrapperRef} className={cx("mj-popover relative inline-flex", className)}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cx(BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS.secondary, triggerClassName)}
        onClick={() => {
          if (open) setOpen(false);
          else openWithFocus("first");
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{trigger}</span>
      </button>
      {open ? (
        <MenuPanel
          menuId={menuId}
          triggerId={triggerId}
          label={label}
          align={align}
          items={items}
          itemRefs={itemRefs}
          onKeyDown={handleMenuKeyDown}
          onSelect={selectItem}
        />
      ) : null}
    </div>
  );
}
