import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useMemo, useRef, useState } from "react";
import { ExportAudioNormSection } from "./export-audio-norm-section";
import {
  ExportController,
  type ExportControllerOptions,
  type ExportControllerState,
  INITIAL_EXPORT_STATE,
} from "./export-controller";
import {
  buildEffectiveSettings,
  createRangeUpdate,
  isActivePhase,
  useExportDialogLifecycle,
} from "./export-dialog-helpers";
import { ExportEncodingFields } from "./export-encoding-fields";
import { ExportPresetGrid } from "./export-preset-grid";
import {
  createExportSettingsFromPreset,
  DEFAULT_TIMELINE_DURATION_FLICKS,
  type ExportSettings,
  resolveCodecForContainer,
  validateExportSettings,
} from "./export-presets";
import {
  ExportDialogFooter,
  ExportDialogHeader,
  ExportProgressPanel,
} from "./export-progress-footer";
import { ExportRangeSection } from "./export-range-section";
import { createBrowserExportRuntime } from "./export-runtime";
import "./export-dialog.css";

export interface ExportDialogProps {
  readonly projectTitle?: string;
  readonly timelineDurationFlicks?: number;
  readonly prepareRuntime?: ExportControllerOptions["prepareRuntime"];
  readonly loadPipeline?: ExportControllerOptions["loadPipeline"];
  readonly onClose: () => void;
}

const DEFAULT_AUDIO_NORM = { enabled: true, targetLufs: -14 } as const;

function buildNextPresetSettings(
  presetId: ExportSettings["presetId"],
  prev: ExportSettings,
): ExportSettings {
  return {
    ...createExportSettingsFromPreset(presetId),
    range: prev.range,
    audioNormalization: prev.audioNormalization ?? DEFAULT_AUDIO_NORM,
  };
}

function ExportDialogAlerts(p: {
  readonly alertMessage: string | null;
  readonly state: ExportControllerState;
}) {
  return (
    <>
      {p.alertMessage !== null ? (
        <p className="studio-export-dialog__alert" role="alert" data-testid="export-error">
          {p.alertMessage}
        </p>
      ) : null}
      {p.state.phase !== "idle" ? <ExportProgressPanel state={p.state} /> : null}
    </>
  );
}

export default function ExportDialog(p: ExportDialogProps) {
  const durationFlicks = p.timelineDurationFlicks ?? DEFAULT_TIMELINE_DURATION_FLICKS;
  const title = p.projectTitle ?? "muejam-project";
  const [settings, setSettings] = useState<ExportSettings>(() => ({
    ...createExportSettingsFromPreset("1080p30"),
    audioNormalization: DEFAULT_AUDIO_NORM,
  }));
  const [rangeStartSec, setRangeStartSec] = useState("0");
  const [rangeEndSec, setRangeEndSec] = useState(() =>
    (durationFlicks / FLICKS_PER_SECOND).toFixed(2),
  );
  const [state, setState] = useState<ExportControllerState>(INITIAL_EXPORT_STATE);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const controllerRef = useRef<ExportController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new ExportController({
      prepareRuntime: p.prepareRuntime ?? createBrowserExportRuntime,
      ...(p.loadPipeline !== undefined ? { loadPipeline: p.loadPipeline } : {}),
      onStateChange: setState,
    });
  }
  useExportDialogLifecycle(backdropRef, closeBtnRef, controllerRef, p.onClose);
  const effectiveSettings = useMemo(
    () => buildEffectiveSettings(settings, rangeStartSec, rangeEndSec),
    [settings, rangeStartSec, rangeEndSec],
  );
  const validation = useMemo(
    () => validateExportSettings(effectiveSettings, durationFlicks),
    [effectiveSettings, durationFlicks],
  );
  const running = isActivePhase(state.phase);
  const alertMessage = state.errorMessage ?? (!validation.ok ? validation.error : null);

  const onSelectPreset = (id: ExportSettings["presetId"]) =>
    setSettings((prev) => buildNextPresetSettings(id, prev));
  const onRangeMode = (mode: "full" | "range") =>
    setSettings((s) => ({
      ...s,
      range: createRangeUpdate(mode, rangeStartSec, rangeEndSec, durationFlicks),
    }));
  const onStart = () =>
    void controllerRef.current?.start({
      title,
      settings: effectiveSettings,
      timelineDurationFlicks: durationFlicks,
    });

  return (
    <div
      ref={backdropRef}
      className="studio-export-dialog-backdrop"
      data-testid="export-dialog-backdrop"
    >
      <section
        className="studio-export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-export-dialog-title"
        data-testid="export-dialog"
      >
        <ExportDialogHeader closeBtnRef={closeBtnRef} onClose={p.onClose} />
        <div className="studio-export-dialog__body">
          <ExportPresetGrid
            selectedPresetId={settings.presetId}
            disabled={running}
            onSelectPreset={onSelectPreset}
          />
          <ExportEncodingFields
            settings={settings}
            disabled={running}
            onContainerChange={(c) =>
              setSettings((s) => ({ ...s, container: c, codec: resolveCodecForContainer(c) }))
            }
            onCodecChange={(codec) => setSettings((s) => ({ ...s, codec }))}
            onNumberField={(field, value) => setSettings((s) => ({ ...s, [field]: value }))}
          />
          <ExportRangeSection
            mode={settings.range.mode}
            timelineDurationFlicks={durationFlicks}
            rangeStartSec={rangeStartSec}
            rangeEndSec={rangeEndSec}
            disabled={running}
            onModeChange={onRangeMode}
            onStartSecChange={setRangeStartSec}
            onEndSecChange={setRangeEndSec}
          />
          <ExportAudioNormSection
            value={settings.audioNormalization ?? DEFAULT_AUDIO_NORM}
            disabled={running}
            onChange={(audioNormalization) => setSettings((s) => ({ ...s, audioNormalization }))}
          />
          <ExportDialogAlerts alertMessage={alertMessage} state={state} />
        </div>
        <ExportDialogFooter
          running={running}
          canStart={validation.ok}
          state={state}
          container={settings.container}
          onCancel={() => controllerRef.current?.cancel()}
          onClose={p.onClose}
          onStart={onStart}
        />
      </section>
    </div>
  );
}
