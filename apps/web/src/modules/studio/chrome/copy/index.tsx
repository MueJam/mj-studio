"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { Locale } from "../../../../lib/locale";
import { STUDIO_COPY_AR } from "./ar";
import { STUDIO_COPY_EN } from "./en";
import type { StudioCopy } from "./types";

export type { StudioCopy, StudioExtraPanelCopy, StudioExtraPanelId, StudioModalId } from "./types";

export function getStudioCopy(locale: Locale): StudioCopy {
  return locale === "ar" ? STUDIO_COPY_AR : STUDIO_COPY_EN;
}

const StudioCopyContext = createContext<StudioCopy>(STUDIO_COPY_EN);

export function StudioCopyProvider({
  locale,
  children,
}: {
  readonly locale: Locale;
  readonly children: ReactNode;
}) {
  return (
    <StudioCopyContext.Provider value={getStudioCopy(locale)}>
      {children}
    </StudioCopyContext.Provider>
  );
}

export function useStudioCopy(): StudioCopy {
  return useContext(StudioCopyContext);
}
