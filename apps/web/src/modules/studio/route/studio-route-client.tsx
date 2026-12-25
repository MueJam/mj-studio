"use client";

import { useEffect, useState } from "react";
import type { Locale } from "../../../lib/locale";
import { type HydrationResult, hydrateStudioProject } from "../runtime-bridge/hydrate-project";
import { StudioBridgeProvider, useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { TouchSpikeShell } from "../touch-spike/touch-spike-shell";
import { StudioCapabilityFallback } from "./studio-capability-fallback";
import { StudioHydrationState } from "./studio-hydration-state";

export interface StudioRouteClientProps {
  readonly locale: Locale;
  readonly projectId: string | null;
}

function StudioCapabilityGate({ locale }: { readonly locale: Locale }) {
  const bridge = useStudioBridge();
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
  return <TouchSpikeShell locale={locale} />;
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

  if (state.kind !== "ready") {
    return (
      <StudioHydrationState
        locale={locale}
        projectId={projectId}
        state={state}
        onRetry={() => setRetryNonce((prev) => prev + 1)}
      />
    );
  }

  return (
    <StudioBridgeProvider project={state.doc} source={state.source}>
      <StudioCapabilityGate locale={locale} />
    </StudioBridgeProvider>
  );
}
