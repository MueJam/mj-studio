import { useEffect, useRef } from "react";

export interface PlayheadCanvasProps {
  readonly percent: number;
  readonly className?: string;
}

function cssVar(element: HTMLElement, name: string, fallback: string): string {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  return value.length > 0 ? value : fallback;
}

export function PlayheadCanvas({ percent, className }: PlayheadCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const draw = (): void => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const top = 1.6 * rem;
      const bottom = rect.height - 0.15 * rem;
      const x = Math.min(rect.width, Math.max(0, (rect.width * percent) / 100));
      const iris = cssVar(host, "--iris", "#4300db");
      const windowColor = cssVar(host, "--cut-window", "#fbf8f2");
      ctx.fillStyle = iris;
      ctx.beginPath();
      ctx.roundRect(x - 1, top, 2, Math.max(0, bottom - top), 2);
      ctx.fill();
      const radius = 0.35 * rem;
      ctx.beginPath();
      ctx.arc(x, top, radius + 2, 0, Math.PI * 2);
      ctx.fillStyle = windowColor;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, top, radius, 0, Math.PI * 2);
      ctx.fillStyle = iris;
      ctx.fill();
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(host);
    return () => observer.disconnect();
  }, [percent]);

  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: decorative playhead canvas is not focusable
    <canvas
      ref={canvasRef}
      className={className ?? "cutroom__playhead-canvas"}
      aria-hidden="true"
    />
  );
}
