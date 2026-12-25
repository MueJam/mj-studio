"use client";

import { DirectionProvider as BaseDirectionProvider } from "@base-ui/react/direction-provider";
import type { ReactNode } from "react";

export type UiDirection = "ltr" | "rtl";

export interface DirectionProviderProps {
  readonly direction?: UiDirection;
  readonly children: ReactNode;
}

export function DirectionProvider({ direction = "ltr", children }: DirectionProviderProps) {
  return <BaseDirectionProvider direction={direction}>{children}</BaseDirectionProvider>;
}
