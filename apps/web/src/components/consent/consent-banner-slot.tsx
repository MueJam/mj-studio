"use client";

import { type ComponentType, useEffect, useState } from "react";
import type { Locale } from "../../lib/locale";

export interface ConsentBannerSlotProps {
  readonly locale: Locale;
  readonly placement?: "bottom" | "top-corner";
}

/**
 * Defers loading `ConsentBanner` + `lib/analytics` until after initial paint
 * so static marketing entry JS stays <= 150 KiB gz while preserving consent gating.
 */
export function ConsentBannerSlot({ locale, placement }: ConsentBannerSlotProps) {
  const [Banner, setBanner] = useState<ComponentType<ConsentBannerSlotProps> | null>(null);

  useEffect(() => {
    let active = true;
    void import("./consent-banner").then((m) => {
      if (active) setBanner(() => m.ConsentBanner);
    });
    return () => {
      active = false;
    };
  }, []);

  if (Banner === null) return null;
  return <Banner locale={locale} {...(placement !== undefined ? { placement } : {})} />;
}
