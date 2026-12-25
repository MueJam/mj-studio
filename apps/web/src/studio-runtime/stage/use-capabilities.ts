"use client";

import {
  type BrowserCapabilityReport,
  type CapabilityRoutingDecision,
  detectAndRouteCapabilities,
  type ProbeOptions,
} from "@muejam/media-engine/capabilities";
import { useEffect, useState } from "react";

export type CapabilityStatus = "probing" | "ready" | "blocked";
export interface CapabilityState {
  readonly status: CapabilityStatus;
  readonly report: BrowserCapabilityReport | null;
  readonly decision: CapabilityRoutingDecision | null;
  readonly errorMessage: string | null;
}
export type CapabilityProbeFn = (options?: ProbeOptions) => Promise<{
  readonly report: BrowserCapabilityReport;
  readonly decision: CapabilityRoutingDecision;
}>;

const INITIAL: CapabilityState = {
  status: "probing",
  report: null,
  decision: null,
  errorMessage: null,
};

/** Main-thread T-011 startup capability probe hook (`<= 60` LOC). */
export function useCapabilities(
  probe: CapabilityProbeFn = detectAndRouteCapabilities,
): CapabilityState {
  const [state, setState] = useState<CapabilityState>(INITIAL);
  useEffect(() => {
    let active = true;
    void probe()
      .then((res) => {
        if (!active) return;
        setState({
          status: res.decision.canRunStudio ? "ready" : "blocked",
          report: res.report,
          decision: res.decision,
          errorMessage: null,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({
          status: "blocked",
          report: null,
          decision: null,
          errorMessage: error instanceof Error ? error.message : "Capability probe failed.",
        });
      });
    return () => {
      active = false;
    };
  }, [probe]);
  return state;
}
