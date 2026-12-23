import { FLICKS_PER_SECOND } from "@muejam/sdk";
import {
  Button,
  Panel,
  PanelHeader,
  PauseIcon,
  PlayIcon,
  StepBackIcon,
  StepForwardIcon,
} from "@muejam/ui";
import { useEffect, useRef, useState } from "react";
import { type IStudioPlaybackBridge, STUDIO_ASPECT_IDS, type StudioAspectId } from "./types";

/** WeakSet prevents double `transferControlToOffscreen()` throws under React 19 StrictMode. */
const transferredCanvases = new WeakSet<HTMLCanvasElement>();

export interface ViewportPanelProps {
  readonly aspectId: StudioAspectId;
  readonly bridge: IStudioPlaybackBridge;
  readonly durationFlicks: number;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onAnnounce: (msg: string) => void;
}

/** Center WebGPU-ready preview viewport (`<= 140` LOC) with zero inline styles. */
export function ViewportPanel({
  aspectId,
  bridge,
  durationFlicks,
  onAspectChange,
  onAnnounce,
}: ViewportPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playingUi, setPlayingUi] = useState<boolean>(() => bridge.isPlaying());

  useEffect(() => {
    setPlayingUi(bridge.isPlaying());
    return bridge.subscribePlaying?.(setPlayingUi);
  }, [bridge]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || !bridge.attachViewportOffscreen) return;
    if (typeof canvas.transferControlToOffscreen !== "function") return;
    if (transferredCanvases.has(canvas)) return;
    transferredCanvases.add(canvas);
    bridge.attachViewportOffscreen(canvas.transferControlToOffscreen());
  }, [bridge]);

  const handleTogglePlay = (): void => {
    bridge.togglePlay();
    const next = bridge.isPlaying();
    setPlayingUi(next);
    onAnnounce(next ? "Playing" : "Paused");
  };

  const stepBy = (deltaSec: number): void => {
    const cur = bridge.clockReader.getPlayheadFlicks();
    const next = Math.min(Math.max(0, cur + deltaSec * FLICKS_PER_SECOND), durationFlicks);
    bridge.seekToFlicks(next);
    onAnnounce(deltaSec < 0 ? "Stepped back 1 second" : "Stepped forward 1 second");
  };

  return (
    <Panel ariaLabel="Preview viewport" className="mj-area-viewport">
      <PanelHeader title="Viewport">
        <fieldset className="mj-segmented" aria-label="Aspect ratio">
          <legend className="mj-visually-hidden">Aspect ratio</legend>
          {STUDIO_ASPECT_IDS.map((id) => (
            <Button
              key={id}
              data-testid={`aspect-${id}`}
              aria-pressed={aspectId === id}
              onClick={() => onAspectChange(id)}
            >
              {id}
            </Button>
          ))}
        </fieldset>
      </PanelHeader>
      <div className="mj-viewport-stage">
        <div className="mj-viewport-frame" data-aspect={aspectId} data-testid="viewport-frame">
          <canvas
            ref={canvasRef}
            className="mj-viewport-canvas"
            data-testid="viewport-canvas"
            width={1280}
            height={720}
            aria-label="Video preview canvas"
          />
        </div>
      </div>
      <div className="mj-transport-bar">
        <Button iconOnly aria-label="Step back 1 second" onClick={() => stepBy(-1)}>
          <StepBackIcon />
        </Button>
        <Button
          variant="primary"
          iconOnly
          aria-label={playingUi ? "Pause playback" : "Start playback"}
          aria-pressed={playingUi}
          data-testid="transport-play"
          onClick={handleTogglePlay}
        >
          {playingUi ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <Button iconOnly aria-label="Step forward 1 second" onClick={() => stepBy(1)}>
          <StepForwardIcon />
        </Button>
      </div>
    </Panel>
  );
}
