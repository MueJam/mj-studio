"use client";

import { DirectionProvider as BaseDirectionProvider } from "@base-ui/react/direction-provider";
import { createContext, type ReactNode, useContext } from "react";

export type UiDirection = "ltr" | "rtl";

const UiDirectionContext = createContext<UiDirection | undefined>(undefined);

export function useContainingDirection(): UiDirection | undefined {
  return useContext(UiDirectionContext);
}

export interface DirectionProviderProps {
  readonly direction?: UiDirection;
  readonly children: ReactNode;
}

export function DirectionProvider({ direction = "ltr", children }: DirectionProviderProps) {
  return (
    <UiDirectionContext.Provider value={direction}>
      <BaseDirectionProvider direction={direction}>{children}</BaseDirectionProvider>
    </UiDirectionContext.Provider>
  );
}
