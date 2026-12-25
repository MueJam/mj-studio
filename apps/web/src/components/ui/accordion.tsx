"use client";

import { ChevronDown } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { cx } from "../../lib/cx";

export interface AccordionItem {
  readonly id: string;
  readonly title: ReactNode;
  readonly content: ReactNode;
  readonly disabled?: boolean;
}

export interface AccordionProps {
  readonly items: readonly AccordionItem[];
  readonly allowMultiple?: boolean;
  readonly defaultOpenIds?: readonly string[];
  readonly label?: string;
  readonly className?: string;
}

export function Accordion({
  items,
  allowMultiple = false,
  defaultOpenIds = [],
  label,
  className,
}: AccordionProps) {
  const [openIds, setOpenIds] = useState<readonly string[]>(defaultOpenIds);
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();

  function toggle(id: string): void {
    setOpenIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (allowMultiple) return [...current, id];
      return [id];
    });
  }

  const focusableIndexes = items
    .map((item, index) => (item.disabled ? -1 : index))
    .filter((index) => index >= 0);

  function focusTrigger(index: number): void {
    const count = focusableIndexes.length;
    if (count === 0) return;
    const next = focusableIndexes[((index % count) + count) % count];
    if (next !== undefined) triggerRefs.current[next]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const position = focusableIndexes.indexOf(index);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusTrigger(position + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusTrigger(position - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTrigger(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTrigger(focusableIndexes.length - 1);
    }
  }

  return (
    <section
      aria-label={label}
      className={cx("flex flex-col border-t-2 border-border-subtle", className)}
    >
      {items.map((item, index) => {
        const expanded = openIds.includes(item.id);
        const triggerId = `${baseId}-trigger-${item.id}`;
        const panelId = `${baseId}-panel-${item.id}`;
        return (
          <div key={item.id} className="border-b-2 border-border-subtle">
            <h3 className="m-0">
              <button
                ref={(element) => {
                  triggerRefs.current[index] = element;
                }}
                id={triggerId}
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                disabled={item.disabled}
                className="mj-focus-ring flex min-h-11 w-full items-center justify-between gap-3 px-1 py-3 text-start text-base font-semibold text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:text-ink-muted"
                onClick={() => toggle(item.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
              >
                <span>{item.title}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={cx(
                    "size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                    expanded && "rotate-180",
                  )}
                />
              </button>
            </h3>
            <section
              id={panelId}
              aria-labelledby={triggerId}
              hidden={!expanded}
              className="px-1 pb-4 text-body text-ink"
            >
              {item.content}
            </section>
          </div>
        );
      })}
    </section>
  );
}
