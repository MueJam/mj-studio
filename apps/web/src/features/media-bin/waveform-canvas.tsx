import { useEffect, useRef } from "react";

export interface WaveformCanvasProps {
  readonly peaks: readonly number[];
  readonly label?: string;
  readonly theme?: string;
}

const WIDTH_PX = 120;
const HEIGHT_PX = 26;

function drawWaveform(canvas: HTMLCanvasElement, peaks: readonly number[]): void {
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  canvas.width = Math.round(WIDTH_PX * dpr);
  canvas.height = Math.round(HEIGHT_PX * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, WIDTH_PX, HEIGHT_PX);
  const styles = getComputedStyle(canvas);
  const color =
    styles.getPropertyValue("--st-waveform").trim() ||
    styles.getPropertyValue("--st-action").trim() ||
    "#4300db";
  ctx.fillStyle = color;
  if (peaks.length === 0) return;
  const midY = HEIGHT_PX / 2;
  const step = Math.max(2, WIDTH_PX / peaks.length);
  for (let index = 0; index < peaks.length; index += 1) {
    const amp = Math.min(1, Math.max(0.05, peaks[index] ?? 0));
    const barHeight = amp * (HEIGHT_PX - 4);
    ctx.fillRect(index * step, midY - barHeight / 2, Math.max(1, step - 1), barHeight);
  }
}

export default function WaveformCanvas({ peaks, label, theme }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas !== null) drawWaveform(canvas, peaks);
  }, [peaks, theme]);

  return (
    <canvas
      ref={canvasRef}
      className="studio-waveform"
      width={WIDTH_PX}
      height={HEIGHT_PX}
      aria-label={label}
      aria-hidden={label === undefined ? "true" : undefined}
      role={label === undefined ? undefined : "img"}
    />
  );
}
