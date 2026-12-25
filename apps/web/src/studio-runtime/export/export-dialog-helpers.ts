import { type RefObject, useEffect } from "react";
import type { ExportController, ExportControllerPhase } from "./export-controller";
import { type ExportSettings, parseSecondsToFlicks } from "./export-presets";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function formatPhaseLabel(phase: ExportControllerPhase): string {
  switch (phase) {
    case "idle":
      return "Ready";
    case "preparing":
      return "Preparing export pipeline…";
    case "pass1-loudness":
      return "Pass 1: measuring loudness…";
    case "encoding":
      return "Encoding video and audio…";
    case "validating":
      return "Finalizing & validating container…";
    case "done":
      return "Export complete";
    case "cancelled":
      return "Export cancelled";
    case "error":
      return "Export failed";
  }
}

export function formatEtaSeconds(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds)) return "—";
  const rounded = Math.max(0, Math.ceil(etaSeconds));
  if (rounded < 60) return `${rounded}s left`;
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s left`;
}

export function formatBitrateMbps(bitrateBps: number): string {
  if (!Number.isFinite(bitrateBps)) return "";
  return String(Number((bitrateBps / 1_000_000).toFixed(3)));
}

export function isActivePhase(phase: ExportControllerPhase): boolean {
  return (
    phase === "preparing" ||
    phase === "pass1-loudness" ||
    phase === "encoding" ||
    phase === "validating"
  );
}

export function buildEffectiveSettings(
  settings: ExportSettings,
  rangeStartSec: string,
  rangeEndSec: string,
): ExportSettings {
  if (settings.range.mode === "full") return settings;
  return {
    ...settings,
    range: {
      mode: "range",
      startFlicks: parseSecondsToFlicks(rangeStartSec) ?? Number.NaN,
      endFlicks: parseSecondsToFlicks(rangeEndSec) ?? Number.NaN,
    },
  };
}

export function createRangeUpdate(
  mode: "full" | "range",
  rangeStartSec: string,
  rangeEndSec: string,
  durationFlicks: number,
): ExportSettings["range"] {
  if (mode === "full") return { mode: "full" };
  return {
    mode: "range",
    startFlicks: parseSecondsToFlicks(rangeStartSec) ?? 0,
    endFlicks: parseSecondsToFlicks(rangeEndSec) ?? durationFlicks,
  };
}

export function trapDialogFocusKey(
  container: Pick<HTMLElement, "querySelectorAll">,
  activeElement: Element | null,
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">,
): boolean {
  if (event.key !== "Tab") return false;
  const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (first === undefined || last === undefined) return false;
  if (event.shiftKey && (activeElement === first || activeElement === null)) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && activeElement === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function useExportDialogLifecycle(
  backdropRef: RefObject<HTMLDivElement | null>,
  closeBtnRef: RefObject<HTMLButtonElement | null>,
  controllerRef: RefObject<ExportController | null>,
  onClose: () => void,
): void {
  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const controller = controllerRef.current;
    return () => {
      controller?.dispose();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [closeBtnRef, controllerRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      const backdrop = backdropRef.current;
      if (backdrop !== null) {
        trapDialogFocusKey(backdrop, document.activeElement, event);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [backdropRef, onClose]);

  useEffect(() => {
    const backdrop = backdropRef.current;
    if (backdrop === null) return;
    const stopOutsideDismiss = (event: PointerEvent): void => event.stopPropagation();
    backdrop.addEventListener("pointerdown", stopOutsideDismiss);
    return () => backdrop.removeEventListener("pointerdown", stopOutsideDismiss);
  }, [backdropRef]);
}
