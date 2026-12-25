"use client";

import {
  type BrowserCapabilityReport,
  type CapabilityRoutingDecision,
  detectAndRouteCapabilities,
} from "@muejam/media-engine/capabilities";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { createLocalSabPlaybackBridge } from "../../../studio-runtime/stage/default-bridge";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import { createTimelineKernelPort } from "../../../studio-runtime/timeline/kernel-factory";
import type { TimelineKernelPort } from "../../../studio-runtime/timeline/kernel-types";
import type { ClipMediaRef } from "./legacy-blocks-types";

export interface StudioBridgeContextValue {
  readonly project: StudioProjectDocument;
  readonly source: "seed" | "opfs" | "cloud";
  readonly cloudRevision: number;
  readonly rawBlocksJson: Readonly<Record<string, unknown>>;
  readonly clipMediaRefs: Readonly<Record<string, ClipMediaRef>>;
  readonly kernel: TimelineKernelPort | null;
  readonly playbackBridge: IStudioPlaybackBridge | null;
  readonly capabilityReport: BrowserCapabilityReport | null;
  readonly capabilityDecision: CapabilityRoutingDecision | null;
  readonly crossOriginIsolated: boolean;
  readonly hasSharedArrayBuffer: boolean;
  readonly renderCountRef: { current: number };
}

const StudioBridgeContext = createContext<StudioBridgeContextValue | null>(null);

export function useStudioBridge(): StudioBridgeContextValue {
  const value = useContext(StudioBridgeContext);
  if (value === null) throw new Error("useStudioBridge must be used inside StudioBridgeProvider.");
  return value;
}

export interface StudioBridgeProviderProps {
  readonly project: StudioProjectDocument;
  readonly source: "seed" | "opfs" | "cloud";
  readonly cloudRevision?: number;
  readonly rawBlocksJson?: Readonly<Record<string, unknown>>;
  readonly clipMediaRefs?: Readonly<Record<string, ClipMediaRef>>;
  readonly children: ReactNode;
}

/**
 * React 19 StrictMode-safe runtime bridge owner: creates fresh kernel + playback
 * bridge handles per effect mount and disposes them cleanly on unmount/remount.
 */
export function StudioBridgeProvider({
  project,
  source,
  cloudRevision = 0,
  rawBlocksJson = {},
  clipMediaRefs = {},
  children,
}: StudioBridgeProviderProps) {
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;

  const [kernel, setKernel] = useState<TimelineKernelPort | null>(null);
  const [playbackBridge, setPlaybackBridge] = useState<IStudioPlaybackBridge | null>(null);
  const [capReport, setCapReport] = useState<BrowserCapabilityReport | null>(null);
  const [capDecision, setCapDecision] = useState<CapabilityRoutingDecision | null>(null);

  const isolated = typeof globalThis !== "undefined" && globalThis.crossOriginIsolated === true;
  const hasSab =
    typeof globalThis !== "undefined" && typeof globalThis.SharedArrayBuffer === "function";

  useEffect(() => {
    let disposed = false;
    let bridge: IStudioPlaybackBridge | null = null;
    let activeKernel: TimelineKernelPort | null = null;

    if (isolated) {
      bridge = createLocalSabPlaybackBridge();
      setPlaybackBridge(bridge);
      void createTimelineKernelPort().then((port) => {
        if (disposed) {
          port.dispose();
          return;
        }
        activeKernel = port;
        setKernel(port);
      });
    }

    void detectAndRouteCapabilities()
      .then((res) => {
        if (disposed) return;
        setCapReport(res.report);
        setCapDecision(res.decision);
      })
      .catch(() => {
        if (disposed) return;
        setCapReport(null);
        setCapDecision(null);
      });

    return () => {
      disposed = true;
      bridge?.dispose();
      activeKernel?.dispose();
    };
  }, [isolated]);

  const value: StudioBridgeContextValue = {
    project,
    source,
    cloudRevision,
    rawBlocksJson,
    clipMediaRefs,
    kernel,
    playbackBridge,
    capabilityReport: capReport,
    capabilityDecision: capDecision,
    crossOriginIsolated: isolated,
    hasSharedArrayBuffer: hasSab,
    renderCountRef,
  };

  return <StudioBridgeContext.Provider value={value}>{children}</StudioBridgeContext.Provider>;
}
