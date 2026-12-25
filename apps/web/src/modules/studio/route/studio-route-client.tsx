"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import type { Locale } from "../../../lib/locale";
import { type HydrationResult, hydrateStudioProject } from "../runtime-bridge/hydrate-project";
import { StudioBridgeProvider, useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { StudioCapabilityFallback } from "./studio-capability-fallback";
import { StudioHydrationState } from "./studio-hydration-state";

const StudioDesktopShell = lazy(() =>
  import("./studio-desktop-shell").then((m) => ({ default: m.StudioDesktopShell })),
);
const StudioMobileShell = lazy(() =>
  import("../mobile/studio-mobile-shell").then((m) => ({ default: m.StudioMobileShell })),
);

export interface StudioRouteClientProps {
  readonly locale: Locale;
  readonly projectId: string | null;
}

function useIsDesktopViewport(): boolean | null {
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
    setIsDesktop(mq.matches);
    const onChange = (evt: MediaQueryListEvent) => setIsDesktop(evt.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

function StudioViewportSkeleton({ locale }: { readonly locale: Locale }) {
  const label = locale === "ar" ? "جارٍ تجهيز مساحة المونتاج…" : "Preparing Studio workspace…";
  return (
    <output
      data-testid="studio-viewport-skeleton"
      aria-label={label}
      className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-paper text-ink"
    >
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-border-subtle border-t-iris motion-reduce:animate-none" />
      <span className="text-small font-semibold text-ink-muted">{label}</span>
    </output>
  );
}

function StudioCapabilityGate({
  locale,
  onReloadCloud,
}: {
  readonly locale: Locale;
  readonly onReloadCloud: () => void;
}) {
  const bridge = useStudioBridge();
  const isDesktop = useIsDesktopViewport();
  if (!bridge.crossOriginIsolated) {
    return (
      <StudioCapabilityFallback
        locale={locale}
        decision={bridge.capabilityDecision}
        crossOriginIsolated={false}
        variant="blocking"
      />
    );
  }
  if (isDesktop === null) return <StudioViewportSkeleton locale={locale} />;
  return (
    <Suspense fallback={<StudioViewportSkeleton locale={locale} />}>
      {isDesktop ? (
        <StudioDesktopShell locale={locale} onReloadCloud={onReloadCloud} />
      ) : (
        <StudioMobileShell locale={locale} onReloadCloud={onReloadCloud} />
      )}
    </Suspense>
  );
}

export function StudioRouteClient({ locale, projectId }: StudioRouteClientProps) {
  const [retryNonce, setRetryNonce] = useState(0);
  const [state, setState] = useState<HydrationResult | { readonly kind: "loading" }>({
    kind: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void retryNonce;
    setState({ kind: "loading" });

    void hydrateStudioProject(projectId, { signal: controller.signal }).then((result) => {
      if (!active) return;
      setState(result);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [projectId, retryNonce]);

  const reload = () => setRetryNonce((prev) => prev + 1);

  if (state.kind !== "ready") {
    return (
      <StudioHydrationState locale={locale} projectId={projectId} state={state} onRetry={reload} />
    );
  }

  return (
    <StudioBridgeProvider
      project={state.doc}
      source={state.source}
      {...(state.cloudRevision !== undefined ? { cloudRevision: state.cloudRevision } : {})}
      {...(state.rawBlocksJson !== undefined ? { rawBlocksJson: state.rawBlocksJson } : {})}
      {...(state.clipMediaRefs !== undefined ? { clipMediaRefs: state.clipMediaRefs } : {})}
    >
      <StudioCapabilityGate locale={locale} onReloadCloud={reload} />
    </StudioBridgeProvider>
  );
}
