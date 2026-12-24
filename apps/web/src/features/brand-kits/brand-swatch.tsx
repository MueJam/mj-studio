import { HEX_COLOR_REGEX } from "@muejam/sdk";
import { useEffect, useRef } from "react";

/** CSP-safe `<canvas>` color swatch (no inline style attributes). */
export function BrandSwatch({ hex, label }: { readonly hex: string; readonly label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (ctx === null || ctx === undefined) return;
    ctx.clearRect(0, 0, 24, 24);
    ctx.fillStyle = HEX_COLOR_REGEX.test(hex) ? hex : "#171411";
    ctx.fillRect(0, 0, 24, 24);
  }, [hex]);

  return (
    <canvas
      ref={ref}
      width={24}
      height={24}
      className="studio-brand__swatch"
      role="img"
      aria-label={`${label} color ${hex}`}
    />
  );
}
