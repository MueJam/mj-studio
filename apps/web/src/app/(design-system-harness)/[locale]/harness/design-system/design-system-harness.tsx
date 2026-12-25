"use client";

import { DirectionProvider } from "../../../../../components/ui";
import { HarnessContent } from "./harness-content";
import { HarnessControls } from "./harness-controls";
import { getHarnessCopy, type HarnessLocale } from "./harness-copy";
import { HarnessDarkScope } from "./harness-dark-scope";
import { HarnessOverlays } from "./harness-overlays";

export interface DesignSystemHarnessProps {
  readonly locale: HarnessLocale;
  readonly dir: "rtl" | "ltr";
}

export function DesignSystemHarness({ locale, dir }: DesignSystemHarnessProps) {
  const copy = getHarnessCopy(locale);
  return (
    <DirectionProvider direction={dir}>
      <main
        data-testid="design-system-harness"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8"
      >
        <header className="flex flex-col gap-2 border-b-2 border-border pb-4">
          <h1 className="text-h1 font-bold">{copy.header.title}</h1>
          <p className="text-lead text-ink-muted">{copy.header.lead}</p>
          <p dir="ltr" className="text-label font-mono uppercase tracking-wide text-cairo-blue">
            Alexandria · JetBrains Mono · {locale.toUpperCase()}
          </p>
        </header>
        <HarnessControls copy={copy} />
        <HarnessOverlays copy={copy} />
        <HarnessContent copy={copy} />
        <HarnessDarkScope copy={copy} />
      </main>
    </DirectionProvider>
  );
}
