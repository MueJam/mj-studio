"use client";

import { useEffect, useRef } from "react";
import { isValidHexColor } from "./palette-presets";

export interface BrandKitSwatchCanvasProps {
  readonly primary: string;
  readonly accent: string;
  readonly background: string;
}

/** Paints palette colors onto `<canvas>` with zero inline CSS properties. */
export function BrandKitSwatchCanvas({ primary, accent, background }: BrandKitSwatchCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (canvas === null || ctx === null || ctx === undefined) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const colors = [background, primary, accent];
    const bandW = canvas.width / colors.length;
    for (let i = 0; i < colors.length; i += 1) {
      const hex = colors[i] ?? "";
      if (!isValidHexColor(hex)) continue;
      ctx.fillStyle = hex;
      ctx.fillRect(Math.round(i * bandW), 0, Math.ceil(bandW), canvas.height);
    }
  }, [accent, background, primary]);

  return (
    <canvas
      ref={ref}
      width={96}
      height={28}
      aria-label={`${background} / ${primary} / ${accent}`}
      className="h-7 w-24 shrink-0 border-2 border-border"
    />
  );
}
