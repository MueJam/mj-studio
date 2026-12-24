import type {
  CapabilityBlockingReason,
  CapabilityRoutingDecision,
  CapabilityWarningCode,
} from "@muejam/media-engine/capabilities";

export const BLOCKING_REASON_COPY: Readonly<Record<CapabilityBlockingReason, string>> = {
  WEBGPU_UNSUPPORTED:
    "WebGPU is unavailable in this browser. Use a recent Chrome, Edge, or Safari with GPU acceleration enabled.",
  OFFSCREEN_CANVAS_UNSUPPORTED:
    "OffscreenCanvas is unavailable. Update your browser to run hardware-isolated rendering.",
  VIDEO_FRAME_UNSUPPORTED:
    "WebCodecs VideoFrame is unavailable. Switch to a WebCodecs-capable browser.",
  H264_DECODE_UNSUPPORTED: "Hardware H.264 decoding is unavailable on this device/browser.",
  AUDIO_WORKLET_UNSUPPORTED:
    "Web Audio AudioWorklet is unavailable. Update your browser for real-time audio playback.",
};

export const WARNING_CODE_COPY: Readonly<Record<CapabilityWarningCode, string>> = {
  SOFTWARE_WEBGPU_ADAPTER:
    "Software WebGPU adapter detected — preview quality and frame rate may be reduced.",
  UNSUPPORTED_H264_FALLBACK_WEBM: "H.264 encode unavailable — exports will fall back to WebM.",
  NO_LOCAL_EXPORT_PIPELINE: "Local hardware export unavailable — use cloud rendering when enabled.",
  NO_LOCAL_AUDIO_DECODER: "Local audio decoder unavailable — timeline playback runs silent.",
  NON_ISOLATED_MESSAGE_PORT:
    "Cross-origin isolation unavailable — using MessagePort audio fallback.",
  OPFS_UNAVAILABLE: "OPFS storage unavailable — edits stay in memory for this session.",
  LOW_OPFS_QUOTA_LRU:
    "Low browser storage quota — regenerable proxies and caches will evict automatically.",
};

export interface CapabilityFallbackProps {
  readonly decision: CapabilityRoutingDecision | null;
  readonly errorMessage: string | null;
  readonly onNavigateBilling?: () => void;
}

export function CapabilityFallback({
  decision,
  errorMessage,
  onNavigateBilling,
}: CapabilityFallbackProps) {
  const reasons = decision?.blockingReasons ?? [];
  return (
    <section
      className="studio-cap-fallback"
      role="alert"
      data-testid="capability-fallback"
      aria-label="Unsupported browser capabilities"
    >
      <h1 className="studio-cap-fallback__title">This browser cannot run Muejam Studio</h1>
      <p className="studio-cap-fallback__lead">
        {errorMessage ??
          "Muejam Studio requires WebGPU, WebCodecs, OffscreenCanvas, and AudioWorklet for local-first editing."}
      </p>
      {reasons.length > 0 ? (
        <ul className="studio-cap-fallback__list">
          {reasons.map((reason) => (
            <li key={reason} data-blocking-reason={reason}>
              <strong>{reason}</strong>: {BLOCKING_REASON_COPY[reason]}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="studio-cap-fallback__actions">
        <a className="studio-cap-fallback__link" href="/">
          Return home
        </a>
        {onNavigateBilling !== undefined ? (
          <button
            type="button"
            className="studio-tl-btn"
            data-testid="go-billing"
            onClick={onNavigateBilling}
          >
            Billing
          </button>
        ) : null}
      </div>
    </section>
  );
}

export interface CapabilityWarningsProps {
  readonly warnings: readonly CapabilityWarningCode[];
  readonly onDismiss?: () => void;
}

export function CapabilityWarnings({ warnings, onDismiss }: CapabilityWarningsProps) {
  if (warnings.length === 0) return null;
  return (
    <aside
      className="studio-cap-warnings"
      role="status"
      aria-label="Capability notices"
      data-testid="capability-warnings"
    >
      <ul className="studio-cap-warnings__list">
        {warnings.map((code) => (
          <li key={code} data-warning-code={code}>
            {WARNING_CODE_COPY[code]}
          </li>
        ))}
      </ul>
      {onDismiss !== undefined ? (
        <button
          type="button"
          className="studio-tl-btn"
          aria-label="Dismiss capability notices"
          onClick={onDismiss}
        >
          Dismiss
        </button>
      ) : null}
    </aside>
  );
}
