"use client";

import { DirectionProvider } from "../../../../../components/ui";
import { HarnessContent } from "./harness-content";
import { HarnessControls } from "./harness-controls";
import { HarnessDarkScope } from "./harness-dark-scope";
import { HarnessOverlays } from "./harness-overlays";

export interface DesignSystemHarnessProps {
  readonly locale: "ar" | "en";
  readonly dir: "rtl" | "ltr";
}

export function DesignSystemHarness({ locale, dir }: DesignSystemHarnessProps) {
  const isArabic = locale === "ar";
  return (
    <DirectionProvider direction={dir}>
      <main
        data-testid="design-system-harness"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8"
      >
        <header className="flex flex-col gap-2 border-b-2 border-border pb-4">
          <h1 className="text-h1 font-bold">
            {isArabic ? "نظام تصميم الطباعة القاهرية" : "Cairo Print design system"}
          </h1>
          <p className="text-lead text-ink-muted">
            {isArabic
              ? "مرجع المكوّنات والحالات واللغة العربية والإنجليزية."
              : "Component, state, RTL/LTR and accessibility harness."}
          </p>
          <p className="text-label font-mono uppercase tracking-wide text-cairo-blue">
            Alexandria · JetBrains Mono · {locale.toUpperCase()}
          </p>
        </header>
        <HarnessControls isArabic={isArabic} />
        <HarnessOverlays isArabic={isArabic} />
        <HarnessContent isArabic={isArabic} />
        <HarnessDarkScope isArabic={isArabic} />
      </main>
    </DirectionProvider>
  );
}
