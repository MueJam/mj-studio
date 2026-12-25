"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { type ReactNode, useEffect, useState } from "react";
import { cx } from "../../lib/cx";
import { DirectionProvider, type UiDirection, useContainingDirection } from "./direction";

export interface TabItem {
  readonly value: string;
  readonly label: ReactNode;
  readonly content: ReactNode;
  readonly disabled?: boolean;
}

export interface TabsProps {
  readonly items: readonly TabItem[];
  readonly defaultValue?: string;
  readonly value?: string;
  readonly onValueChange?: (value: string) => void;
  readonly label: string;
  readonly dir?: UiDirection;
  readonly className?: string;
}

function readDocumentDirection(): UiDirection {
  const value = document.documentElement.dir;
  return value === "rtl" ? "rtl" : "ltr";
}

export function Tabs({
  items,
  defaultValue,
  value,
  onValueChange,
  label,
  dir,
  className,
}: TabsProps) {
  const containingDir = useContainingDirection();
  const [ambientDir, setAmbientDir] = useState<UiDirection | undefined>(undefined);
  useEffect(() => {
    if (dir === undefined && containingDir === undefined) {
      setAmbientDir(readDocumentDirection());
    }
  }, [dir, containingDir]);
  const resolvedDir = dir ?? containingDir ?? ambientDir ?? "ltr";
  const fallback = defaultValue ?? items[0]?.value;
  return (
    <DirectionProvider direction={resolvedDir}>
      <BaseTabs.Root
        defaultValue={value === undefined ? fallback : undefined}
        value={value}
        onValueChange={(next) => onValueChange?.(String(next))}
        className={cx("flex flex-col gap-3", className)}
      >
        <BaseTabs.List
          aria-label={label}
          activateOnFocus
          className="flex flex-wrap gap-1 border-b-2 border-border-subtle"
        >
          {items.map((item) => (
            <BaseTabs.Tab
              key={item.value}
              value={item.value}
              disabled={item.disabled}
              className="mj-focus-ring min-h-11 border-b-2 border-transparent px-4 text-base font-semibold text-ink-muted transition-colors duration-150 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-muted aria-selected:border-iris aria-selected:text-iris motion-reduce:transition-none"
            >
              {item.label}
            </BaseTabs.Tab>
          ))}
        </BaseTabs.List>
        {items.map((item) => (
          <BaseTabs.Panel
            key={item.value}
            value={item.value}
            className="mj-focus-ring text-body text-ink"
          >
            {item.content}
          </BaseTabs.Panel>
        ))}
      </BaseTabs.Root>
    </DirectionProvider>
  );
}
